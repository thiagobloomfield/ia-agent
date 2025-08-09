import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import fetch from "node-fetch";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434/api/generate";
const MODEL = process.env.OLLAMA_MODEL || "codellama:13b";

function sanitizePath(p) {
  return p
    .trim()
    .replace(/^\/+/, "")
    .replace(/["']/g, "")
    .replace(/[,].*$/, "")
    .replace(/[{}]/g, "");
}

async function callOllama(prompt) {
  const body = {
    model: MODEL,
    prompt,
    max_tokens: 2000,
  };

  const res = await fetch(OLLAMA_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Ollama error ${res.status}: ${text}`);
  }
  const text = await res.text();
  return text;
}

function parseCodeBlock(text) {
  // Pega bloco único do tipo
  // ```/path/file.ext
  // content
  // ```
  const regex = /```([\s\S]+?)```/;
  const match = text.match(regex);
  if (!match) return null;

  const block = match[1].trim();
  const lines = block.split(/\r?\n/);
  if (lines.length < 2) return null;

  const rawPath = lines.shift();
  const filePath = sanitizePath(rawPath);
  const content = lines.join("\n");

  if (!filePath || !/\.[a-z0-9]+$/i.test(filePath)) return null;

  return { path: filePath, content };
}

function writeFile(f) {
  const fullPath = path.join(process.cwd(), f.path);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, f.content, "utf8");
  console.log(`Salvo: ${f.path}`);
}

async function main() {
  // 1) Perguntar ao modelo os arquivos que precisa gerar
  const promptListaArquivos = `
Você é um assistente para gerar backend NestJS + MongoDB CRUD para clientes (nome, email, telefone).
Responda apenas com uma lista JSON de strings, que são os caminhos dos arquivos necessários para esse projeto.
Exemplo de resposta:

[
  "/backend/package.json",
  "/backend/src/app.module.ts",
  "/backend/src/clients/clients.controller.ts"
]

Sem mais texto fora do JSON.
`;

  console.log("Pedindo lista de arquivos...");
  const listaRaw = await callOllama(promptListaArquivos);

  let arquivos;
  try {
    arquivos = JSON.parse(listaRaw);
  } catch {
    console.error("Não foi possível interpretar a lista JSON de arquivos:");
    console.error(listaRaw);
    return;
  }

  console.log("Lista de arquivos recebida:");
  console.log(arquivos);

  // 2) Para cada arquivo, pedir o conteúdo em chamadas separadas
  for (const arquivo of arquivos) {
    const promptConteudo = `
Você é um assistente para gerar backend NestJS + MongoDB CRUD para clientes (nome, email, telefone).
Gere apenas o conteúdo do arquivo ${arquivo}, sem nenhum texto fora do código.
Responda no formato de bloco de código:

\`\`\`
${arquivo}
<conteúdo do arquivo>
\`\`\`
`;

    console.log(`Gerando arquivo: ${arquivo}`);
    const resposta = await callOllama(promptConteudo);
    const bloco = parseCodeBlock(resposta);
    if (!bloco) {
      console.warn(`Não foi possível extrair o conteúdo do arquivo ${arquivo}. Resposta completa:`);
      console.warn(resposta);
      continue;
    }
    writeFile(bloco);
  }

  // 3) Rodar npm install na pasta backend
  try {
    console.log("Rodando npm install na pasta backend...");
    execSync("npm install", { stdio: "inherit", cwd: path.join(process.cwd(), "backend") });
  } catch (e) {
    console.error("Erro ao rodar npm install:", e);
  }

  console.log("Projeto gerado e dependências instaladas com sucesso!");
}

main().catch((err) => {
  console.error("Erro inesperado:", err);
});
