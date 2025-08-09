// agent-ollama.js
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import readline from 'readline';

// CONFIG
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434/api/generate';
const MODEL = process.env.OLLAMA_MODEL || 'codellama:13b'; // troque conforme seu modelo

function readPromptFile(promptPath) {
  return fs.readFileSync(promptPath, 'utf8');
}

async function callOllama(prompt) {
  // payload shape pode variar dependendo da versão do Ollama local.
  // Esse exemplo assume endpoint /api/generate que aceita { model, prompt, ... }
  const body = {
    model: MODEL,
    prompt,
    max_tokens: 4000
  };

  const res = await fetch(OLLAMA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Ollama erro ${res.status}: ${text}`);
  }

  const data = await res.text(); // alguns endpoints retornam texto direto
  // Se sua versão retorna JSON com campo .response ou .text, ajuste aqui.
  return data;
}

function parseCodeBlocks(text) {
  // encontra blocos ```...```
  const regex = /```(?:\r?\n)?([\s\S]*?)```/g;
  const files = [];
  let m;
  while ((m = regex.exec(text)) !== null) {
    const block = m[1].trimStart();
    // primeira linha = path
    const lines = block.split(/\r?\n/);
    const first = lines.shift().trim();
    const content = lines.join('\n').replace(/\n$/, '');
    // valida caminho
    if (!first || first.startsWith('//') || first.startsWith('#')) continue;
    const relPath = first;
    files.push({ path: relPath, content });
  }
  return files;
}

function writeFiles(files) {
  for (const f of files) {
    const fullPath = path.join(process.cwd(), f.path);
    const dir = path.dirname(fullPath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(fullPath, f.content, 'utf8');
    console.log('WROTE', f.path);
  }
}

function runCommand(cmd, cwd = process.cwd()) {
  console.log('> Exec:', cmd);
  execSync(cmd, { stdio: 'inherit', cwd, env: process.env });
}

async function generateAndWrite(promptFile, destPrefix = '') {
  console.log('Lendo prompt:', promptFile);
  const prompt = readPromptFile(promptFile);

  console.log('Chamando modelo local...');
  const resposta = await callOllama(prompt);

  // salva raw
  const rawOutPath = path.join(process.cwd(), 'output', destPrefix || 'raw', `${path.basename(promptFile)}.resp.txt`);

  const caminhoLimpo = rawOutPath
    .trim()
    .replace(/["']/g, '') // remove aspas
    .replace(/[,].*$/, ''); // remove vírgulas e qualquer coisa depois
  const pasta = path.dirname(caminhoLimpo);

  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(caminhoLimpo, resposta, 'utf8');
  console.log('Resposta salva em', caminhoLimpo);

  const files = parseCodeBlocks(resposta);
  if (files.length === 0) {
    console.warn('Nenhum arquivo identificado nos blocos. Verifique o formato do prompt / resposta.');
    return;
  }

  // Se os paths vierem sem prefixo, prefixa com destPrefix
  const finalFiles = files.map(f => {
    const p = f.path.startsWith('/') ? f.path.slice(1) : f.path;
    return { path: path.join(destPrefix || '', p), content: f.content };
  });

  writeFiles(finalFiles);

  console.log(`Arquivos criados: ${finalFiles.length}`);
  return finalFiles;
}

// CLI simples
async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const escolha = await new Promise(res => rl.question('Gerar (1) backend, (2) frontend, (3) ambos? ', ans => res(ans.trim())));
  rl.close();

  try {
    if (escolha === '1' || escolha === '3') {
      await generateAndWrite('./prompts/backend.txt', 'backend');
    }
    if (escolha === '2' || escolha === '3') {
      await generateAndWrite('./prompts/frontend.txt', 'frontend');
    }

    console.log('\nPróximo passo sugerido: revisar package.json gerado e rodar npm install nas pastas /backend e /frontend.');
    console.log('Se quiser, posso automaticamente rodar npm install e iniciar os projetos. (execute manualmente ou automatize aqui).');
  } catch (err) {
    console.error('Erro:', err);
  }
}

main();
