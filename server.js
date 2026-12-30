
require('dotenv').config();

const express = require('express');
const path = require('path');
const { KINDORA_SYSTEM_PROMPT } = require('./kindoraPrompt');
const app = express();
const PORT = process.env.PORT || 3000;
// ----------------------------------------
// SEO FILES
// ----------------------------------------

app.get('/sitemap.xml', (req, res) => {
    res.type('application/xml');
    res.sendFile(path.join(__dirname, 'sitemap.xml'));
});

app.get('/robots.txt', (req, res) => {
    res.type('text/plain');
    res.sendFile(path.join(__dirname, 'robots.txt'));
});

const MODEL = '@cf/zai-org/glm-4.7-flash';
const MAX_MESSAGE_LENGTH = 2000;

app.use(express.json({ limit: '20kb' }));
app.use(express.static(__dirname));

// ----------------------------------------
// HOME PAGE
// ----------------------------------------

app.get('/', (req, res) => {
    res.sendFile(__dirname + '/index.html');
});

// ----------------------------------------
// API STATUS
// ----------------------------------------

app.get('/api/status', (req, res) => {
    const accountConfigured = Boolean(
        process.env.CLOUDFLARE_ACCOUNT_ID
    );

    const tokenConfigured = Boolean(
        process.env.CLOUDFLARE_API_TOKEN
    );

    res.json({
        status: 'running',
        application: 'KINDSPACE AI',
        aiProvider: 'Cloudflare Workers AI',
        model: MODEL,
        accountConfigured,
        tokenConfigured,
        configured: accountConfigured && tokenConfigured
    });
});

// ----------------------------------------
// KINDORA CHAT API
// ----------------------------------------

app.post('/api/chat', async (req, res) => {
    try {
        const message = req.body?.message;

        if (
            typeof message !== 'string' ||
            !message.trim()
        ) {
            return res.status(400).json({
                error: 'Please enter a valid message.'
            });
        }

        if (message.length > MAX_MESSAGE_LENGTH) {
            return res.status(400).json({
                error: 'Your message is too long.'
            });
        }

        const accountId =
            process.env.CLOUDFLARE_ACCOUNT_ID;

        const apiToken =
            process.env.CLOUDFLARE_API_TOKEN;

        if (!accountId || !apiToken) {
            console.error(
                'Cloudflare credentials are missing.'
            );

            return res.status(503).json({
                error: 'AI service configuration is incomplete.'
            });
        }

        if (
            typeof KINDORA_SYSTEM_PROMPT !== 'string' ||
            !KINDORA_SYSTEM_PROMPT.trim()
        ) {
            console.error('KINDORA system prompt is missing.');

            return res.status(500).json({
                error: 'KINDORA configuration error.'
            });
        }

        const endpoint =
            `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`;

        console.log('Sending request to Cloudflare...');
        console.log('Model:', MODEL);

        const cloudflareResponse = await fetch(endpoint, {
            method: 'POST',

            headers: {
                Authorization: `Bearer ${apiToken}`,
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

                max_completion_tokens: 800,

                temperature: 0.6,

                chat_template_kwargs: {
                    enable_thinking: false
                }
            })
        });

        // Read the raw response before parsing.
        const rawResponse =
            await cloudflareResponse.text();

        console.log(
            'Cloudflare HTTP status:',
            cloudflareResponse.status
        );

        console.log(
            'Cloudflare response length:',
            rawResponse.length
        );

        if (!rawResponse.trim()) {
            console.error(
                'Cloudflare returned an empty response body.'
            );

            return res.status(502).json({
                error: 'Cloudflare returned an empty response.'
            });
        }

        let result;

        try {
            result = JSON.parse(rawResponse);
        } catch (parseError) {
            console.error(
                'Cloudflare returned invalid JSON:',
                parseError.message
            );

            return res.status(502).json({
                error: 'Cloudflare returned an invalid response.'
            });
        }

        // Check the provider response.
        if (!cloudflareResponse.ok || result.success !== true) {
            console.error(
                'Cloudflare API failure:',
                JSON.stringify(result.errors || [])
            );

            return res.status(502).json({
                error: 'Cloudflare could not generate a response.'
            });
        }

        // Extract assistant response.
        const choice =
            result.result?.choices?.[0];

        const content =
            choice?.message?.content;

        console.log(
            'Cloudflare content type:',
            typeof content
        );

        let reply = '';

        if (typeof content === 'string') {
            reply = content;
        } else if (Array.isArray(content)) {
            reply = content
                .filter(item =>
                    item &&
                    item.type === 'text' &&
                    typeof item.text === 'string'
                )
                .map(item => item.text)
                .join('\n');
        }

        if (!reply.trim()) {
            console.error(
                'Cloudflare returned no usable text.',
                'Finish reason:',
                choice?.finish_reason || 'unknown',
                'Usage:',
                JSON.stringify(result.result?.usage || {})
            );

            return res.status(502).json({
                error: 'Cloudflare did not return a text reply.'
            });
        }

        console.log(
            'KINDORA response generated successfully.'
        );

        return res.json({
            reply: reply.trim()
        });

    } catch (error) {
        console.error(
            'KINDORA API error:',
            error.name,
            error.message
        );

        if (error.name === 'TimeoutError') {
            return res.status(504).json({
                error: 'KINDORA response timed out.'
            });
        }

        return res.status(502).json({
            error: 'KINDORA could not connect to its AI provider.'
        });
    }
});

// ----------------------------------------
// START SERVER
// ----------------------------------------

app.listen(PORT, '0.0.0.0', () => {
    console.log(
        `KINDSPACE AI running on port ${PORT}`
    );

    console.log(
        `KINDORA model: ${MODEL}`
    );
});
