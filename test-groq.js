// test-groq.js
const Groq = require('groq-sdk');

// Use a mesma chave que está no seu .env
const groq = new Groq({ 
    apiKey: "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" 
});

async function listModels() {
    try {
        const models = await groq.models.list();
        console.log('Modelos disponíveis:');
        models.data.forEach(model => {
            console.log(`- ${model.id}`);
        });
    } catch (error) {
        console.error('Erro:', error);
    }
}

listModels();