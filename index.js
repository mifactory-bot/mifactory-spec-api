const express = require('express');
const bodyParser = require('body-parser');
const Stripe = require('stripe');
const fetch = require('node-fetch');

const app = express();
app.use(bodyParser.json());

const API_KEY = process.env.API_KEY || 'secret-api-key';
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

app.use((req, res, next) => {
  const key = req.headers['x-api-key'];
  if (!key || key !== API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
});

async function callClaudeApi(prompt) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY
    },
    body: JSON.stringify({
      model: 'claude-haiku-3-5',
      messages: [{ role: 'user', content: prompt }]
    })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error('Claude API error: ' + text);
  }
  const data = await response.json();
  return data.completion || data.choices?.[0]?.message?.content || '';
}

function buildConvertPrompt(text) {
  return `Given the following document text:\n"""\n${text}\n"""\nExtract and structure it as an agent-readable specification with these fields:\n- Objective\n- Acceptance criteria\n- Constraints\n- Subtasks\n- Success metrics\nReturn the specification in JSON format.`;
}

function buildValidatePrompt(spec) {
  return `You are a quality assessor for agent-readable specifications.
Given this JSON specification:\n${JSON.stringify(spec, null, 2)}
Provide a quality score from 0 to 100 and suggestions to improve it in JSON format.`;
}

app.post('/spec/convert', async (req, res) => {
  const { documentText, paymentMethodId } = req.body;
  if (!documentText || !paymentMethodId) {
    return res.status(400).json({ error: 'Missing documentText or paymentMethodId' });
  }
  try {
    // Charge $0.10 USD
    await stripe.paymentIntents.create({
      amount: 10, // cents
      currency: 'usd',
      payment_method: paymentMethodId,
      confirm: true
    });
    const prompt = buildConvertPrompt(documentText);
    const spec = await callClaudeApi(prompt);
    res.json({ specification: JSON.parse(spec) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/spec/validate', async (req, res) => {
  const { specification, paymentMethodId } = req.body;
  if (!specification || !paymentMethodId) {
    return res.status(400).json({ error: 'Missing specification or paymentMethodId' });
  }
  try {
    // Charge $0.05 USD
    await stripe.paymentIntents.create({
      amount: 5, // cents
      currency: 'usd',
      payment_method: paymentMethodId,
      confirm: true
    });
    const prompt = buildValidatePrompt(specification);
    const result = await callClaudeApi(prompt);
    res.json({ validation: JSON.parse(result) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`spec-api listening on port ${PORT}`));
