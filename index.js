const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const Groq = require('groq-sdk');
const express = require('express');
require('dotenv').config();

// ========== CONFIGURAÇÕES ==========
const apiKey = process.env.GROQ_API_KEY || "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";
const groq = new Groq({ apiKey: apiKey });

const MEU_NUMERO = "558597935916";
const NUMERO_TESTE = "558586412738";

// Configurações Runrun.it
const RUNRUNIT = {
  appKey: "5d34905dc4f5b7bbd96616fd27111300",
  userToken: "3dt0GbitZvU4bvGC8RGs",
  formId: "127400",
  webhookPort: 3000,
  webhookUrl: "https://risa-pleuropneumonic-nonclamorously.ngrok-free.dev/webhook/runrunit"
};

// ========== SERVIDOR WEBHOOK ==========
const app = express();
app.use(express.json());

// Mapeamento temporário: ticket_id -> whatsapp_number
const ticketWhatsAppMap = new Map();

// Variável para controlar se o cliente WhatsApp está pronto
let clientReady = false;
let globalClient = null;

// Endpoint do webhook melhorado
app.post('/webhook/runrunit', async (req, res) => {
  console.log('\n📨 ========== WEBHOOK RECEBIDO ==========');
  console.log('Evento:', req.body.event);
  
  try {
    // Só processa criação de tarefas
    if (req.body.event === 'task:create') {
      const taskData = req.body.data.task;
      const ticketId = taskData.id;
      const customFields = taskData.custom_fields || {};
      
      console.log(`✅ Ticket criado: #${ticketId}`);
      console.log('Campos personalizados:', customFields);
      
      // Tenta extrair o WhatsApp dos campos personalizados
      let whatsappNumber = null;
      
      // Procura em vários nomes possíveis
      const possibleFields = ['whatsapp', 'telefone', 'celular', 'whats', 'phone', 'numero'];
      for (const field of possibleFields) {
        if (customFields[field]) {
          whatsappNumber = customFields[field];
          console.log(`📱 WhatsApp encontrado no campo '${field}': ${whatsappNumber}`);
          break;
        }
      }
      
      // Se não encontrou, tenta buscar pelo email
      if (!whatsappNumber && taskData.user && taskData.user.email) {
        console.log(`🔍 Tentando buscar WhatsApp pelo email: ${taskData.user.email}`);
        whatsappNumber = await getWhatsappByEmail(taskData.user.email);
      }
      
      if (whatsappNumber) {
        // Formata o número para o padrão do WhatsApp
        const formattedNumber = formatWhatsAppNumber(whatsappNumber);
        console.log(`📤 Formatando número: ${whatsappNumber} -> ${formattedNumber}`);
        
        // Aguarda o cliente WhatsApp estar pronto com timeout máximo de 30 segundos
        let waitCount = 0;
        while (!clientReady && waitCount < 30) {
          console.log(`⏳ Aguardando cliente WhatsApp inicializar... (${waitCount + 1}/30)`);
          await new Promise(resolve => setTimeout(resolve, 1000));
          waitCount++;
        }
        
        if (!clientReady) {
          console.log(`❌ Timeout: Cliente WhatsApp não ficou pronto após 30 segundos`);
          res.status(200).send('OK');
          return;
        }
        
        // Aguarda mais 2 segundos para garantir que tudo está estabilizado
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        // Envia mensagem de confirmação usando getChatById que é mais seguro
        const mensagem = `✅ *Ticket Aberto com Sucesso!*\n\n` +
                         `Seu chamado nº *${ticketId}* foi registrado em nosso sistema.\n\n` +
                         `🔍 *Para acompanhar:*\n` +
                         `https://runrun.it/tasks/${ticketId}\n\n` +
                         `👥 Nossa equipe técnica analisará e em breve entrará em contato.\n\n` +
                         `Agradecemos a confiança! 🙏`;
        
        try {
          // Usa getChatById que é mais confiável que sendMessage direto
          const chat = await globalClient.getChatById(formattedNumber);
          await chat.sendMessage(mensagem);
          console.log(`✅ CONFIRMAÇÃO ENVIADA para ${formattedNumber} (Ticket ${ticketId})`);
        } catch (sendError) {
          console.error(`❌ Erro ao enviar mensagem:`, sendError.message);
          // Tenta método alternativo
          try {
            await globalClient.sendMessage(formattedNumber, mensagem);
            console.log(`✅ CONFIRMAÇÃO ENVIADA (método alternativo) para ${formattedNumber}`);
          } catch (fallbackError) {
            console.error(`❌ Falha também no método alternativo:`, fallbackError.message);
          }
        }
        
        // Armazena para referência
        ticketWhatsAppMap.set(ticketId, formattedNumber);
      } else {
        console.log(`⚠️ WhatsApp NÃO ENCONTRADO para o ticket ${ticketId}`);
        console.log('📋 Campos disponíveis no formulário:', Object.keys(customFields));
        console.log('💡 Dica: Adicione um campo "whatsapp" no formulário do Runrun.it');
      }
    } else {
      console.log(`📌 Evento ignorado: ${req.body.event}`);
    }
    
    res.status(200).send('OK');
  } catch (error) {
    console.error('❌ Erro no webhook:', error);
    res.status(200).send('OK'); // Sempre retorna 200 para o Runrun.it
  }
});

// Inicia servidor webhook
app.listen(RUNRUNIT.webhookPort, () => {
  console.log(`🌐 Webhook server rodando na porta ${RUNRUNIT.webhookPort}`);
  console.log(`📡 Endpoint: http://localhost:${RUNRUNIT.webhookPort}/webhook/runrunit`);
});

// ========== FUNÇÕES AUXILIARES ==========

// Função para buscar WhatsApp por email
async function getWhatsappByEmail(email) {
  console.log(`🔍 Buscando WhatsApp para email: ${email}`);
  
  try {
    const response = await fetch(`https://runrun.it/api/v1.0/users?email=${encodeURIComponent(email)}`, {
      method: 'GET',
      headers: {
        'App-Key': RUNRUNIT.appKey,
        'User-Token': RUNRUNIT.userToken,
        'Content-Type': 'application/json'
      }
    });
    
    if (response.ok) {
      const users = await response.json();
      if (users.length > 0 && users[0].custom_fields) {
        const whatsapp = users[0].custom_fields.whatsapp || 
                         users[0].custom_fields.telefone || 
                         users[0].custom_fields.celular;
        if (whatsapp) {
          console.log(`✅ WhatsApp encontrado: ${whatsapp}`);
          return whatsapp;
        }
      }
    } else {
      console.log(`⚠️ Erro na API: ${response.status}`);
      if (response.status === 401) {
        console.log('🔑 Suas chaves do Runrun.it podem estar incorretas. Verifique no painel do Runrun.it');
      }
    }
  } catch (error) {
    console.error('❌ Erro ao buscar usuário:', error.message);
  }
  
  return null;
}

// Função para formatar número do WhatsApp
function formatWhatsAppNumber(number) {
  // Remove caracteres não numéricos
  let cleaned = number.toString().replace(/\D/g, '');
  
  // Se tiver 11 dígitos (DDD + 9 dígitos), adiciona 55
  if (cleaned.length === 11) {
    cleaned = `55${cleaned}`;
  }
  // Se tiver 10 dígitos (DDD + 8 dígitos), adiciona 55
  else if (cleaned.length === 10) {
    cleaned = `55${cleaned}`;
  }
  // Se já tiver 13 dígitos (55 + DDD + 9 dígitos), mantém
  else if (cleaned.length === 13) {
    // já está no formato correto
  }
  
  console.log(`📞 Número formatado: ${cleaned}@c.us`);
  return `${cleaned}@c.us`;
}

// ========== WHATSAPP BOT ==========
const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    headless: true,
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  }
});

// Armazena o client globalmente para uso no webhook
globalClient = client;

client.on('qr', qr => qrcode.generate(qr, {small: true}));

client.on('ready', () => {
  clientReady = true;
  console.log('🚀 WMS EXPERT ONLINE');
  console.log(`📱 Bot configurado para responder com !bot`);
  console.log(`🔗 Webhook configurado: ${RUNRUNIT.webhookUrl}`);
  console.log(`📞 Número do bot: ${MEU_NUMERO}`);
  console.log(`✅ Cliente WhatsApp pronto para receber mensagens!`);
});

let ultimaResposta = new Map();

client.on('message_create', async msg => {
  // Filtros
  if (msg.from.includes('@g.us')) return;
  
  let numeroRemetente = msg.from.replace('@c.us', '');
  const isConversaConsigoMesmo = numeroRemetente === MEU_NUMERO || numeroRemetente === NUMERO_TESTE;
  if (!isConversaConsigoMesmo) return;
  
  if (!msg.fromMe) return;
  
  // Só responde com !bot
  if (!msg.body.startsWith('!bot')) return;
  
  const comando = msg.body.substring(4).trim();
  
  if (comando === '') {
    await client.sendMessage(msg.from, `Olá! Como posso ajudar?

Comandos disponíveis:
• !bot financeiro
• !bot comercial
• !bot conhecer empresa
• !bot ativar sistema
• !bot problema no WMS
• !bot [sua dúvida] - para outras perguntas

Estou aqui para ajudar!`);
    return;
  }
  
  console.log(`\n💬 [COMANDO] !bot ${comando}`);
  
  const lastResponse = ultimaResposta.get(msg.from);
  if (lastResponse === msg.body) return;
  
  const body = comando.toLowerCase();
  
  // ========== REGRAS DE NEGÓCIO ==========
  
  // 1. FINANCEIRO
  if (body.includes('financeiro') || body.includes('fatura') || body.includes('pagamento') || 
      body.includes('boleto') || body.includes('cobrança') || body.includes('preço') || 
      body.includes('valor') || body.includes('custo')) {
    const resposta = "📞 *Contato Financeiro*\n\nEntre em contato com nosso setor financeiro:\n(85) 8641-3456\n\nEstamos à disposição para ajudar com questões de pagamento, boletos e negociações.";
    ultimaResposta.set(msg.from, resposta);
    await client.sendMessage(msg.from, resposta);
    return;
  }
  
  // 2. COMERCIAL
  if (body.includes('comercial') || body.includes('vendas') || body.includes('contratar') || 
      body.includes('orçamento') || body.includes('demonstração') || body.includes('demo') ||
      body.includes('planos') || body.includes('assinar')) {
    const resposta = "💼 *Contato Comercial*\n\nFale com nosso time comercial:\n(85) 9135-0235\n\nTeremos prazer em apresentar nossas soluções e fazer um orçamento personalizado para sua empresa.";
    ultimaResposta.set(msg.from, resposta);
    await client.sendMessage(msg.from, resposta);
    return;
  }
  
  // 3. CONHECER EMPRESA / LOCALIZAÇÃO
  if (body.includes('conhecer') || body.includes('empresa') || body.includes('local') || 
      body.includes('endereço') || body.includes('onde fica') || body.includes('visitar') ||
      body.includes('escritório') || body.includes('sala')) {
    const resposta = "🏢 *Nossa Localização*\n\nSalinas Shopping\nAv. Washington Soares, 909 - Sala 65F\nEdson Queiroz, Fortaleza - CE\n\nEstamos de portas abertas para recebê-lo!";
    ultimaResposta.set(msg.from, resposta);
    await client.sendMessage(msg.from, resposta);
    return;
  }
  
  // 4. ATIVAÇÃO DO SISTEMA WMS LEGADO
  if (body.includes('ativar') || body.includes('ativação') || body.includes('legado') || 
      body.includes('chave') || body.includes('licença') || body.includes('gerar')) {
    const resposta = "🔑 *Ativação do WMS Legado*\n\nAcesse o link abaixo para gerar sua ativação:\nhttps://wms-ativador.vercel.app/gerador\n\nQualquer dúvida durante o processo, estamos à disposição!";
    ultimaResposta.set(msg.from, resposta);
    await client.sendMessage(msg.from, resposta);
    return;
  }
  
  // 5. PROBLEMAS NO WMS - Envia link do formulário e avisa sobre confirmação
  const wmsPalavras = ['problema', 'erro', 'bug', 'falha', 'não funciona', 'travando', 'lento', 
                       'painel', 'dashboard', 'relatório', 'inventário', 'expedição', 'movimentação',
                       'wms', 'desktop', 'web', 'mobile', 'sistema', 'não abre', 'não carrega',
                       'cadastro', 'estoque', 'produto', 'nota fiscal', 'nf-e', 'pedido'];
  
  const isWMSProblem = wmsPalavras.some(palavra => body.includes(palavra));
  
  if (isWMSProblem) {
    const resposta = `🐞 *Abrir Chamado Técnico*\n\n` +
                     `Para abrir um chamado, acesse o formulário abaixo e preencha com os detalhes do problema:\n\n` +
                     `https://runrun.it/pt-BR/forms/${RUNRUNIT.formId}\n\n` +
                     `⚠️ *Importante:* Após preencher o formulário, você receberá uma confirmação automática aqui no WhatsApp com o número do seu chamado.\n\n` +
                     `Nossa equipe técnica analisará e retornará em breve!`;
    ultimaResposta.set(msg.from, resposta);
    await client.sendMessage(msg.from, resposta);
    return;
  }
  
  // ========== SE NÃO FOR NENHUMA REGRA, USA IA ==========
  try {
    console.log("🤖 Processando pergunta com IA...");
    
    let history = userHistory.get(msg.from) || [];
    history.push({ role: "user", content: comando });
    
    if (history.length > 20) history = history.slice(-20);
    
    const messages = [
      { 
        role: "system", 
        content: `Você é o assistente virtual da WMS Expert.

INFORMAÇÕES IMPORTANTES:
- Financeiro: (85) 8641-3456
- Comercial: (85) 9135-0235
- Endereço: Salinas Shopping, Av. Washington Soares, 909 - Sala 65F
- Ativação WMS Legado: https://wms-ativador.vercel.app/gerador
- Abrir chamado técnico: https://runrun.it/pt-BR/forms/127400

DIRETRIZES:
- Seja profissional, objetivo e educado
- Trate o usuário como "você"
- Se perguntarem sobre financeiro, comercial, endereço, ativação ou chamados, forneça as informações acima
- Para dúvidas técnicas sobre o WMS, oriente a abrir chamado
- Para outras perguntas, responda de forma clara e útil`
      },
      ...history
    ];
    
    const chatCompletion = await groq.chat.completions.create({
      messages: messages,
      model: "llama-3.3-70b-versatile",
      temperature: 0.7,
      max_tokens: 500
    });

    const resposta = chatCompletion.choices[0]?.message?.content || "Desculpe, não consegui processar sua solicitação.";
    
    history.push({ role: "assistant", content: resposta });
    userHistory.set(msg.from, history);
    
    ultimaResposta.set(msg.from, resposta);
    await client.sendMessage(msg.from, resposta);
    console.log("✅ Resposta enviada.");

  } catch (error) {
    console.error("❌ Erro:", error.message);
    const erroMsg = "Estou com dificuldades técnicas. Por favor, abra um chamado em: https://runrun.it/pt-BR/forms/127400";
    ultimaResposta.set(msg.from, erroMsg);
    await client.sendMessage(msg.from, erroMsg);
  }
});

const userHistory = new Map();
client.initialize();