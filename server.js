import express from 'express';
import cors from 'cors';
import { query } from '@qwen-code/sdk';

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors({
  origin: '*'
}));
app.use(express.json());

// Handle invalid JSON gracefully without logging full stack traces
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ success: false, error: 'Invalid JSON format in request body' });
  }
  next();
});

/**
 * 1. Standard approach: Accumulate the responses and send as a single JSON
 */
app.post('/api/query', async (req, res) => {
  const { prompt, cwd } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  try {
    const result = query({
      prompt: prompt,
      options: {
        authType: 'qwen-oauth',
        permissionMode: 'yolo',
      },
    });

    let finalAssistantContent = '';
    let finalResult = null;

    for await (const message of result) {
      if (message.type === 'assistant') {
        // Accumulate chunks of the assistant's reply
        let content = message.message.content;
        if (Array.isArray(content)) {
          finalAssistantContent += content.map(c => c.text || '').join('');
        } else if (typeof content === 'object' && content !== null) {
          finalAssistantContent += JSON.stringify(content);
        } else {
          finalAssistantContent += content || '';
        }
      } else if (message.type === 'result') {
        finalResult = message.result;
      }
    }

    // Return the accumulated response to the frontend
    res.json({
      success: true,
      message: finalAssistantContent,
      result: finalResult
    });
  } catch (error) {
    console.error('Error executing query:', error);
    res.status(500).json({ success: false, error: error.message || 'Internal Server Error' });
  }
});

/**
 * 2. Streaming approach: Stream the response back using Server-Sent Events (SSE)
 * Use this if you want the frontend to show the AI typing out the response in real-time.
 */
app.post('/api/query/stream', async (req, res) => {
  const { prompt, cwd } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  // Set headers for SSE streaming
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    const result = query({
      prompt: prompt,
      options: {
        cwd: cwd || '/path/to/your/project',
        authType: 'qwen-oauth',
        permissionMode: 'yolo',
      },
    });

    for await (const message of result) {
      if (message.type === 'assistant') {
        // Stream the chunk to the client
        let content = message.message.content;
        if (Array.isArray(content)) content = content.map(c => c.text || '').join('');
        else if (typeof content === 'object' && content !== null) content = JSON.stringify(content);

        res.write(`data: ${JSON.stringify({ type: 'assistant', content })}\n\n`);
      } else if (message.type === 'result') {
        // Stream the final outcome to the client
        res.write(`data: ${JSON.stringify({ type: 'result', result: message.result })}\n\n`);
      }
    }

    // End the stream
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (error) {
    console.error('Streaming error:', error);
    res.write(`data: ${JSON.stringify({ type: 'error', error: error.message || 'Streaming failed' })}\n\n`);
    res.end();
  }
});

app.listen(port, () => {
  console.log(`Express Backend running on http://localhost:${port}`);
});
