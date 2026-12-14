require('dotenv').config();

const express = require('express');
const { KINDORA_SYSTEM_PROMPT } = require('./kindoraPrompt');

const app = express();
const PORT = process.env.PORT || 3000;

const MODEL = '@cf/zai-org/glm-4.7-flash';

app.use(express.json({ limit: '20kb' }));
app.use(express.static(__dirname));

app.get('/', (req, res) => {
    res.sendFile(__dirname + '/index.html');
});

app.get('/api/status', (req, res) => {
    res.json({
        status: 'running',
        application: 'KINDSPACE AI',
        aiProvider: 'Cloudflare Workers AI',
        model: MODEL,
        configured: Boolean(
            process.env.CLOUDFLARE_ACCOUNT_ID &&
            process.env.CLOUDFLARE_API_TOKEN
        )
    });
});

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

        const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
        const apiToken = process.env.CLOUDFLARE_API_TOKEN;

        if (!accountId || !apiToken) {
            console.error('Cloudflare credentials are not configured.');
            return res.status(503).json({
                error: 'KINDORA is temporarily unavailable. Please try again later.'
            });
        }

        const response = await fetch(
            `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`,
            {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiToken}`,
                    'Content-Type': 'application/json'
                },
                signal: AbortSignal.timeout(120000),
                body: JSON.stringify({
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
                    max_tokens: 400,
                    temperature: 0.6
                })
            }
        );

        const result = await response.json();
        console.log('Cloudflare result type:', typeof result.result);
console.log(
    'Cloudflare result keys:',
    Object.keys(result.result || {})
);

        if (!response.ok || !result.success) {
            console.error(
                'Cloudflare API error:',
                response.status,
                result.errors || 'Unknown error'
            );

            return res.status(502).json({
                error: 'KINDORA could not generate a response. Please try again.'
            });
        }

        const reply = result.result?.choices?.[0]?.message?.content;
        const firstChoice = result.result?.choices?.[0];

console.log(
    "Cloudflare first choice keys:",
    Object.keys(firstChoice || {})
);

console.log(
    "Cloudflare message keys:",
    Object.keys(firstChoice?.message || {})
);

console.log(
    "Cloudflare content type:",
    typeof firstChoice?.message?.content
);

console.log(
    "Cloudflare content length:",
    typeof firstChoice?.message?.content === "string"
        ? firstChoice.message.content.length
        : 0
);

        if (typeof reply !== 'string' || !reply.trim()) {
            console.error('Cloudflare returned an empty response.');
            return res.status(502).json({
                error: 'KINDORA received an empty response. Please try again.'
            });
        }

        return res.json({ reply: reply.trim() });

    } catch (error) {
        console.error('KINDORA API error:', error.message);

        return res.status(502).json({
            error: 'KINDORA could not generate a response. Please try again.'
        });
    }
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`KINDSPACE AI running on port ${PORT}`);
    console.log(`KINDORA model: ${MODEL}`);
});
