import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import OpenAI from 'openai';

dotenv.config();

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

async function gerarProjeto(promptFile, pastaDestino) {
  const prompt = fs.readFileSync(promptFile, 'utf8');

  const resposta = await openai.chat.completions.create({
    model: 'gpt-4.1',
    messages: [{ role: 'user', content: prompt }]
  });

  const conteudo = resposta.choices[0].message.content;

  const outputPath = path.join('./output', pastaDestino);
  fs.mkdirSync(outputPath, { recursive: true });
  fs.writeFileSync(`${outputPath}/codigo.md`, conteudo);

  console.log(`✅ Código gerado em ${outputPath}/codigo.md`);
}

(async () => {
  console.log("🚀 Gerando Backend NestJS...");
  await gerarProjeto('./prompts/backend.txt', 'backend');

  console.log("🚀 Gerando Frontend Angular...");
  await gerarProjeto('./prompts/frontend.txt', 'frontend');

  console.log("🎉 Projeto gerado com sucesso!");
})();
