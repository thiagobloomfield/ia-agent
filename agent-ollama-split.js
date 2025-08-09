import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import fetch from 'node-fetch';
import readline from 'readline';

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434/api/generate';
const MODEL = process.env.OLLAMA_MODEL || 'codellama:13b';

function sanitizePath(p) {
  return p
    .trim()
    .replace(/^\/+/, '')
    .replace(/["']/g, '')
    .replace(/[,].*$/, '')
    .replace(/[{}]/g, '');
}

function parseCodeBlock(text, fallbackPath) {
  const regex = /```(?:\r?\n)?([\s\S]*?)```/g;
  const files = [];
  let m;

  while ((m = regex.exec(text)) !== null) {
    const block = m[1].trimStart();
    const lines = block.split(/\r?\n/);
    const first = lines.shift().trim();
    const content = lines.join('\n').replace(/\n$/, '');
    if (!first || first.startsWith('//') || first.startsWith('#')) continue;
    const relPath = first;
    files.push({ path: relPath, content });
  }

  if (files.length === 0 && text.trim().startsWith('{') && text.trim().endsWith('}')) {
    // fallback: resposta JSON pura, usa fallbackPath
    files.push({ path: fallbackPath, content: text.trim() });
  }

  return files;
}

async function callOllama(prompt) {
  const res = await fetch(OLLAMA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      prompt,
      max_tokens: 2000,
      temperature: 0 // opcional para resposta determinística
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Ollama error ${res.status}: ${text}`);
  }

  const rl = readline.createInterface({
    input: res.body,
    crlfDelay: Infinity,
  });

  let fullResponse = '';

  for await (const line of rl) {
    if (!line.trim()) continue; // pula linhas vazias
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      // se não conseguir parsear, ignora linha
      continue;
    }
    if (parsed.response) {
      fullResponse += parsed.response;
    }
    if (parsed.done) {
      break; // terminou de receber tudo
    }
  }

  return fullResponse;
}

function writeFile(f) {
  if (!f || !f.path) {
    console.error('writeFile chamado com arquivo inválido:', f);
    return;
  }
  if (path.extname(f.path) === '') {
    console.error('writeFile ignorado pois não é arquivo com extensão:', f.path);
    return;
  }
  const fullPath = path.join(process.cwd(), sanitizePath(f.path));
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, f.content, 'utf8');
  console.log(`Salvo: ${f.path}`);
}


function readPromptFile(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

async function generateProjectFromPrompts(filesPromptPath, fileContentPromptPath) {
  console.log(`Usando prompt de arquivos: ${filesPromptPath}`);
  const filesPrompt = readPromptFile(filesPromptPath);

  console.log('Pedindo lista de arquivos...');
  const rawList = await callOllama(filesPrompt);

  let filesList;
  try {
    filesList = JSON.parse(rawList);
  } catch {
    console.error('Erro ao interpretar JSON da lista de arquivos:');
    console.error(rawList);
    return;
  }

  console.log('Arquivos para gerar:', filesList);

  for (const filePath of filesList) {
    let contentPrompt = readPromptFile(fileContentPromptPath);
    contentPrompt = contentPrompt.replace(/{{file_path}}/g, filePath);

    console.log(`Gerando conteúdo do arquivo ${filePath}...`);
    const response = await callOllama(contentPrompt);
    const fileData = parseCodeBlock(response, filePath);

    if (!fileData || fileData.length === 0) {
      console.warn(`Falha ao extrair conteúdo do arquivo ${filePath}. Resposta:`);
      console.warn(response);
      continue;
    }

    for (const f of fileData) {
      if (!f.path) {
        console.warn('Arquivo ignorado por não ter path:', f);
        continue;
      }
      writeFile(f);
    }
  }
}

async function main() {
  try {
    // Gera backend
    await generateProjectFromPrompts('./prompts/backend-files.txt', './prompts/backend-file-content.txt');

    // Gera frontend
    await generateProjectFromPrompts('./prompts/frontend-files.txt', './prompts/frontend-file-content.txt');

    // Após gerar tudo, roda npm install nas pastas backend e frontend
    console.log('Instalando dependências backend...');
    execSync('npm install', { stdio: 'inherit', cwd: path.join(process.cwd(), 'backend') });

    console.log('Instalando dependências frontend...');
    execSync('npm install', { stdio: 'inherit', cwd: path.join(process.cwd(), 'frontend') });

    console.log('Projeto completo gerado e dependências instaladas!');
  } catch (err) {
    console.error('Erro:', err);
  }
}

main();
