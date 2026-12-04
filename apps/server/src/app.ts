import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import {
  Replica,
  type CatalogEntry,
  type DemoScenario,
  type ReplicaSnapshot,
} from '@merklesync/core';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  AIMergeQueue,
  AIService,
  type AIConfig,
  type MergeInputVersion,
} from './ai/service.js';
import { generateScenarioRecords, getCatalogFromReplica } from './demo.js';
import { SyncHub } from './sync.js';

export interface BuildAppOptions {
  initialScenario?: DemoScenario;
  initialSnapshot?: ReplicaSnapshot | null;
  aiConfig?: AIConfig;
}

export interface ServerContext {
  app: FastifyInstance;
  replica: Replica;
  syncHub: SyncHub;
  ai: AIService;
}

function isDemoScenario(v: unknown): v is DemoScenario {
  return v === 'depo' || v === 'saha' || v === 'enerji';
}

export async function buildApp(options?: BuildAppOptions): Promise<ServerContext> {
  const initialRecords =
    options?.initialSnapshot?.records ??
    generateScenarioRecords(options?.initialScenario ?? 'saha');
  const replica = new Replica('server', () => Date.now(), {
    records: initialRecords,
    hlc: options?.initialSnapshot?.hlc,
  });

  const ai = new AIService(options?.aiConfig);
  const syncHub = new SyncHub(replica);
  const aiQueue = new AIMergeQueue(
    replica,
    ai,
    () => syncHub.getPeerLabels(),
    (updated) => {
      syncHub.broadcastPush([updated]);
      syncHub.broadcastInspector();
    },
  );
  syncHub.setAIQueue(aiQueue);

  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });
  await app.register(websocket);

  app.get('/ws', { websocket: true }, (socket) => {
    syncHub.attachClient(socket);
  });

  app.get('/ws/inspector', { websocket: true }, (socket) => {
    syncHub.attachInspector(socket);
  });

  app.get('/health', async () => ({
    ok: true,
    records: replica.all().length,
    clients: syncHub.clientCount(),
  }));

  app.post<{ Body: { scenario?: unknown } }>('/api/demo/reset', async (req, reply) => {
    const scenario = req.body?.scenario;
    if (!isDemoScenario(scenario)) {
      return reply.status(400).send({ error: 'Invalid scenario. Use depo, saha, or enerji.' });
    }

    aiQueue.clear();
    replica.clear();
    replica.mergeRemote(generateScenarioRecords(scenario));
    syncHub.broadcastReset(scenario);

    return {
      ok: true,
      scenario,
      recordCount: replica.all().length,
    };
  });

  app.post<{
    Body: {
      workOrder?: { title?: string; location?: string };
      versions?: MergeInputVersion[];
    };
  }>('/api/ai/semantic-merge', async (req, reply) => {
    const versions = req.body?.versions;
    if (!Array.isArray(versions) || versions.length === 0) {
      return reply.status(400).send({ error: 'versions must be a non-empty array.' });
    }

    const validVersions = versions.filter(
      (v) => v && typeof v.text === 'string' && v.text.trim().length > 0,
    );
    if (validVersions.length === 0) {
      return reply.status(400).send({ error: 'versions must include non-empty text.' });
    }

    const result = await ai.semanticMerge({
      workOrder: {
        title: req.body?.workOrder?.title ?? 'İş Emri',
        location: req.body?.workOrder?.location ?? 'Saha',
      },
      versions: validVersions.map((v) => ({
        text: v.text,
        author: v.author ?? 'Ekip',
        wallTime: typeof v.wallTime === 'number' ? v.wallTime : Date.now(),
      })),
    });

    return result;
  });

  app.post<{
    Body: {
      text?: unknown;
      catalog?: CatalogEntry[];
      workOrderId?: unknown;
    };
  }>('/api/ai/parse-voice-note', async (req, reply) => {
    const text = req.body?.text;
    if (typeof text !== 'string' || text.trim().length === 0) {
      return reply.status(400).send({ error: 'text must be a non-empty string.' });
    }

    const catalog = Array.isArray(req.body?.catalog)
      ? req.body.catalog
      : getCatalogFromReplica(replica);
    const workOrderId =
      typeof req.body?.workOrderId === 'string' && req.body.workOrderId.startsWith('wo:')
        ? req.body.workOrderId
        : 'wo:1042';

    return ai.parseVoiceNote(text, catalog, workOrderId);
  });

  app.addHook('onClose', async () => {
    syncHub.dispose();
  });

  return { app, replica, syncHub, ai };
}
