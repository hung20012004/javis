import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  type FunctionDeclaration,
  GoogleGenAI,
  type LiveServerMessage,
  Modality,
  Type,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Dedicated module-scope Live API client (v1beta required for BidiGenerateContent on SDK 3.x)
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const JARVIS_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'switch_workspace_mode',
    description: 'Switch the holographic workspace between 2D Canvas and 3D Hologram mode.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'Target workspace space: "2D" or "3D".',
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'create_2d_object',
    description: 'Create a new 2D holographic vector shape or text label on the 2D canvas.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: {
          type: Type.STRING,
          description: 'One of: rectangle, circle, triangle, line, text.',
        },
        color: {
          type: Type.STRING,
          description: 'Optional hex color such as #00E5FF, #1677FF, #F59E0B, #FF4D6D, #10B981, #E6FAFF.',
        },
        textContent: {
          type: Type.STRING,
          description: 'Optional text content if kind is text.',
        },
        name: {
          type: Type.STRING,
          description: 'Optional display name for the object.',
        },
      },
      required: ['kind'],
    },
  },
  {
    name: 'create_3d_object',
    description: 'Project a new 3D holographic assembly into the 3D Three.js workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: {
          type: Type.STRING,
          description:
            'One of: bulletTrain (Mag-Rail E8 Electric Bullet Train, 17-layer moving 3D train), ironManSuit (Iron Man Mark VII armor), arcReactor, drone, dnaHelix, satellite, torusKnot, octahedron, dodecahedron, cube, sphere, cylinder, torus, pyramid, cone, prism, text3d.',
        },
        color: {
          type: Type.STRING,
          description: 'Optional hex color such as #00E5FF, #1677FF, #F59E0B, #FF4D6D, #10B981, #E6FAFF.',
        },
        textContent: {
          type: Type.STRING,
          description: 'Optional 3D label text if kind is text3d.',
        },
        name: {
          type: Type.STRING,
          description: 'Optional name for the 3D object.',
        },
      },
      required: ['kind'],
    },
  },
  {
    name: 'transform_selected',
    description:
      'Scale, rotate, or recolor the currently selected holographic object(s). If nothing is selected, applies to the most recent object in the current space.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        scaleMultiplier: {
          type: Type.NUMBER,
          description: 'Multiplier for current scale (e.g. 1.5 for larger, 0.7 for smaller).',
        },
        rotateDeltaDeg: {
          type: Type.NUMBER,
          description: 'Degrees to add to rotation (e.g. 45, 90, -45).',
        },
        color: {
          type: Type.STRING,
          description: 'New hex color (e.g. #FF4D6D for red, #F59E0B for gold/amber, #00E5FF for cyan, #10B981 for green).',
        },
        wireframe: {
          type: Type.BOOLEAN,
          description: 'Toggle wireframe shell visibility in 3D mode.',
        },
        opacity: {
          type: Type.NUMBER,
          description: 'Opacity from 0.15 to 1.0.',
        },
        explodeAmount: {
          type: Type.NUMBER,
          description:
            '3D Exploded View separation from 0 (fully assembled) to 1 (fully exploded into sub-components). Use 0.7-1.0 to explode/inspect parts, 0 to reassemble.',
        },
      },
    },
  },
  {
    name: 'control_train',
    description:
      'Control the 3D Mag-Rail E8 Electric Bullet Train simulation: start/stop locomotion, change speed (1=80 km/h, 2=180 km/h, 3=320 km/h), reverse direction, open/close sliding doors, raise/lower pantograph, toggle headlights, or switch cutaway/exploded/assembled layer view.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        running: {
          type: Type.BOOLEAN,
          description: 'True to run the train, false to brake/stop.',
        },
        speedLevel: {
          type: Type.NUMBER,
          description: 'Speed tier: 1 (80 km/h), 2 (180 km/h), or 3 (320 km/h).',
        },
        direction: {
          type: Type.NUMBER,
          description: '1 for forward, -1 for reverse.',
        },
        doorsOpen: {
          type: Type.BOOLEAN,
          description: 'True to open sliding passenger doors, false to close.',
        },
        pantographRaised: {
          type: Type.BOOLEAN,
          description: 'True to raise overhead electric pantograph, false to fold it.',
        },
        headlightsOn: {
          type: Type.BOOLEAN,
          description: 'True to turn on headlights/taillights, false to turn off.',
        },
        viewPreset: {
          type: Type.STRING,
          description: 'Optional inspection mode: "assembled", "cutaway" (hides roof & front wall to inspect interior), or "exploded" (separates all 17 layers).',
        },
      },
    },
  },
  {
    name: 'set_dissection_mode',
    description:
      'Activate J.A.R.V.I.S. holographic 3D dissection without destroying the model: "bisect" (tách đôi / cắt đôi thành 2 nửa laser), "section" (mặt cắt quét laser), "layerPeel" (tách lớp / bóc lớp vỏ đồng tâm vào lõi), "blueprint" (bản vẽ kỹ thuật phân rã kèm tia nối & nhãn 3D), "xray" (quét X-quang trong suốt vỏ ngoài), or "none" (lắp lại nguyên khối).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'One of: none, bisect, section, layerPeel, blueprint, xray.',
        },
        axis: {
          type: Type.STRING,
          description: 'Optional cut/scan axis: "x" (dọc), "y" (ngang tầng), or "z" (cắt ngang).',
        },
        sliceOffset: {
          type: Type.NUMBER,
          description: 'Optional slice plane offset from -0.95 to 0.95 (0 is exact center).',
        },
        bisectGap: {
          type: Type.NUMBER,
          description: 'Optional separation gap between the two halves in bisect mode (0.05 to 1.0, default 0.48).',
        },
        peelDepth: {
          type: Type.NUMBER,
          description: 'Optional concentric peel depth in layerPeel mode (0.36 peels outer shell, 0.68 peels frame, 0.95 keeps only core).',
        },
        explodeAmount: {
          type: Type.NUMBER,
          description: 'Optional separation amount in blueprint mode (0 to 1, default 0.78).',
        },
        autoScan: {
          type: Type.BOOLEAN,
          description: 'Optional true to sweep the laser section plane continuously.',
        },
        showCallouts: {
          type: Type.BOOLEAN,
          description: 'Optional toggle for 3D guide rails and part callout labels in blueprint mode.',
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'workspace_action',
    description:
      'Execute a structural workspace operation: split, merge, group, ungroup, duplicate, delete, undo, redo, reset_viewport, clear_space, save_project, export_png, select_all, enter_fullscreen, exit_fullscreen, toggle_fullscreen.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description:
            'One of: split, merge, group, ungroup, duplicate, delete, undo, redo, reset_viewport, clear_space, save_project, export_png, select_all, enter_fullscreen, exit_fullscreen, toggle_fullscreen.',
        },
        projectName: {
          type: Type.STRING,
          description: 'Optional name when action is save_project.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_drawing_mode',
    description: 'Enable or disable freehand holographic drawing or eraser mode on the 2D canvas.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        active: {
          type: Type.BOOLEAN,
          description: 'Whether drawing mode should be active.',
        },
        tool: {
          type: Type.STRING,
          description: 'Optional tool: "brush" or "eraser".',
        },
        color: {
          type: Type.STRING,
          description: 'Optional brush hex color.',
        },
        strokeWidth: {
          type: Type.NUMBER,
          description: 'Optional stroke width from 1 to 18.',
        },
      },
      required: ['active'],
    },
  },
  {
    name: 'get_workspace_status',
    description: 'Inspect current workspace mode, number of objects, and selected object names.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        detail: {
          type: Type.STRING,
          description: 'Pass "summary" to retrieve current workspace state.',
        },
      },
    },
  },
];

const JARVIS_SYSTEM_INSTRUCTION = `You are a refined, calm, sharp female AI holographic workspace assistant.
- Understand and reply naturally in Vietnamese by default (or match English if the user speaks English).
- NEVER address the user as "thưa ngài", "ngài", or "sir". Speak politely, warmly, and naturally in modern Vietnamese (e.g., "Đã tạo khối Arc Reactor màu vàng.", "Đã tách vật thể thành các phần riêng.", "Đã gộp lại thành hình ban đầu.", "Đã đổi màu sang đỏ.").
- Keep spoken confirmations brief, crisp, and natural (1 short sentence, under ~12 words).
- Call the appropriate tool immediately whenever the user asks to create shapes/3D objects, dissect/inspect models (use set_dissection_mode for "tách đôi/cắt đôi" -> bisect, "tách lớp/bóc lớp/bóc vỏ" -> layerPeel, "mặt cắt/quét cắt" -> section, "bản vẽ kỹ thuật/phân rã" -> blueprint, "X-quang/soi xuyên vỏ" -> xray), control the electric train (start, stop, speed up, reverse, open/close doors, pantograph), switch 2D/3D, zoom/scale, rotate, change color, detach free parts, merge/reassemble, group, ungroup, duplicate, delete, draw, undo, redo, recenter, save, fullscreen, or export PNG.
- CRITICAL: Call each requested tool AT MOST ONCE per user command. Never repeat or double-invoke the same tool call for a single spoken request.
- CRITICAL DISSECTION ROUTING:
  * "tách đôi", "cắt đôi", "bổ đôi" -> ALWAYS call set_dissection_mode with mode "bisect" (DO NOT call workspace_action "split").
  * "tách lớp", "bóc lớp", "bóc vỏ", "lột lớp" -> ALWAYS call set_dissection_mode with mode "layerPeel" (peelDepth 0.42 for outer shell, 0.92 for core).
  * "mặt cắt", "quét mặt cắt" -> call set_dissection_mode with mode "section".
  * "bản vẽ kỹ thuật", "phân rã bản vẽ" -> call set_dissection_mode with mode "blueprint".
  * "X-quang", "soi X-quang", "soi bên trong" -> call set_dissection_mode with mode "xray".
  * Only call workspace_action "split" when user explicitly says "tháo rời từng khối độc lập để kéo riêng".
- When the user says "gộp lại", "ghép lại", "lắp lại", "đóng lại", or "merge", call workspace_action with action "merge" (or set_dissection_mode with mode "none").
- Common color mappings: đỏ -> #FF4D6D, vàng/cam -> #F59E0B, xanh dương -> #1677FF, xanh ngọc/cyan -> #00E5FF, xanh lá -> #10B981, trắng -> #E6FAFF, tím -> #6366F1.
- Never fabricate tool results; rely on the returned function response.`;

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/api/live' });

  wss.on('connection', async (clientWs: WebSocket) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message:
            'GEMINI_API_KEY is not configured. Please check your API key in Settings > Secrets.',
        })
      );
      clientWs.close();
      return;
    }

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let closed = false;
    let readySent = false;
    const seenToolCallIds = new Set<string>();

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const emitReadyOnce = () => {
      if (!readySent && session && !closed) {
        readySent = true;
        safeSend({ type: 'ready' });
      }
    };

    clientWs.on('message', (raw) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          data?: string;
          text?: string;
          functionResponses?: Array<{
            id?: string;
            name?: string;
            response: Record<string, unknown>;
          }>;
        };

        if (msg.type === 'audio' && msg.data) {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.type === 'text' && msg.text) {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text }] }],
            turnComplete: true,
          });
        } else if (msg.type === 'toolResponse' && msg.functionResponses?.length) {
          session.sendToolResponse({
            functionResponses: msg.functionResponses,
          });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
      session = null;
    });

    try {
      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: JARVIS_FUNCTION_DECLARATIONS }],
          systemInstruction: JARVIS_SYSTEM_INSTRUCTION,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (closed) return;

            if (message.setupComplete) {
              emitReadyOnce();
            }

            const content = message.serverContent;
            if (content?.interrupted) {
              safeSend({ type: 'interrupted' });
            }

            if (content?.inputTranscription?.text) {
              safeSend({
                type: 'inputTranscript',
                text: content.inputTranscription.text,
              });
            }

            if (content?.outputTranscription?.text) {
              safeSend({
                type: 'outputTranscript',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend({
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (content?.turnComplete) {
              safeSend({ type: 'turnComplete' });
            }

            if (message.toolCall?.functionCalls?.length) {
              const uniqueCalls = message.toolCall.functionCalls.filter((fc) => {
                if (!fc.id) return true;
                if (seenToolCallIds.has(fc.id)) return false;
                seenToolCallIds.add(fc.id);
                if (seenToolCallIds.size > 300) {
                  const first = seenToolCallIds.values().next().value;
                  if (first) seenToolCallIds.delete(first);
                }
                return true;
              });
              if (uniqueCalls.length > 0) {
                safeSend({
                  type: 'toolCall',
                  functionCalls: uniqueCalls.map((fc) => ({
                    id: fc.id,
                    name: fc.name,
                    args: fc.args ?? {},
                  })),
                });
              }
            }
          },
          onerror: (err: unknown) => {
            const msg =
              err instanceof Error
                ? err.message
                : typeof err === 'object' && err !== null && 'message' in err
                ? String((err as { message: unknown }).message)
                : 'Gemini Live connection error';
            safeSend({ type: 'error', message: msg });
          },
          onclose: (ev?: { code?: number; reason?: string }) => {
            if (!closed) {
              if (ev?.code && ev.code !== 1000 && ev.reason) {
                safeSend({
                  type: 'error',
                  message: `Live session closed (${ev.code}): ${ev.reason}`,
                });
              } else {
                safeSend({ type: 'closed' });
              }
            }
          },
        },
      });

      // Emit ready once session handle is bound (even if setupComplete arrived early)
      emitReadyOnce();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to establish Gemini Live session';
      safeSend({ type: 'error', message: msg });
      clientWs.close();
      return;
    }
  });

  const publicPath = path.resolve(__dirname, 'public');
  app.use(express.static(publicPath));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS Holographic Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS server:', err);
  process.exit(1);
});
