
require('dotenv').config();

const express = require('express');
const { KINDORA_SYSTEM_PROMPT } = require('./kindoraPrompt');

const app = express();
const PORT = process.env.PORT || 3000;

const OLLAMA_URL = 'http://localhost:11434/api/chat';
const MODEL = 'qwen3:1.7b';

app.use(express.json({ limit: '20kb' }));

// Serve KINDSPACE frontend files
app.use(express.static(__dirname));

app.get('/', (req, res) => {
    res.sendFile(__dirname + '/index.html');
});

// Backend status
app.get('/api/status', (req, res) => {
    res.json({
        status: 'running',
        application: 'KINDSPACE AI',
        aiProvider: 'Ollama',
        model: MODEL
    });
});

// KINDORA local generative AI endpoint
app.post('/api/chat', async (req, res) => {
    try {
        const message = req.body?.message;

        if (typeof message !== 'string' || !message.trim()) {
            return res.status(400).json({
                error: 'Please enter a valid message.'
            });
        }

        if (message.length > 2000) {
            return res.status(400).json({
                error: 'Your message is too long.'
            });
        }

        const response = await fetch(OLLAMA_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            signal: AbortSignal.timeout(180000),
            body: JSON.stringify({
                model: MODEL,
                think: false,
                messages: [
                    {
                        role: 'system',
                        content: KINDORA_SYSTEM_PROMPT
                    },
                    {
                        role: 'user',
                        content: message.trim()
                    }
                ],
                stream: false,
                options: {
                    temperature: 0.7,
                    num_predict: 300
                }
            })
        });

        if (!response.ok) {
            const errorDetails = await response.text();

            console.error(
                'Ollama error:',
                response.status,
                errorDetails
            );

            return res.status(502).json({
                error: 'KINDORA could not generate a response. Please try again.'
            });
        }

        const result = await response.json();
        const reply = result.message?.content;

        if (typeof reply !== 'string' || !reply.trim()) {
            throw new Error('Empty AI response.');
        }

        return res.json({
            reply: reply.trim()
        });

    } catch (error) {
        console.error('KINDORA API error:', error.message);

        return res.status(502).json({
            error: 'KINDORA could not generate a response. Please try again.'
        });
    }
});

// Start server
app.listen(PORT, "0.0.0.0", () => {
    console.log(`KINDSPACE AI running at http://localhost:${PORT}`);
    console.log(`KINDORA using local model: ${MODEL}`);
});


 
