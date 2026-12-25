import { channelError, normalizedUrl } from './channel-store.mjs';
import { fetchModelList } from './model-catalog.mjs';

const messages = {
  invalidRequest: '请求格式无效。',
  notFound: '渠道或模型不存在。',
  settingsConflict: '设置已更新，请刷新后重试。',
  invalidChannel: '渠道或模型设置无效。',
  keyRequired: '更改地址时请重新输入密钥。',
  settingsUnavailable: '设置存储暂不可用。',
  serviceError: '渠道设置服务暂不可用。',
  keyRejected: '上游拒绝了密钥，请检查后再试。',
  modelListUnavailable: '无法获取模型列表，可手动输入模型。',
};

const fieldsByOperation = {
  createChannel: ['channel'],
  updateChannel: ['channelId', 'patch'],
  deleteChannel: ['channelId'],
  createModel: ['channelId', 'model'],
  createModels: ['channelId', 'models'],
  updateModel: ['channelId', 'modelId', 'patch'],
  deleteModel: ['channelId', 'modelId'],
};

function objectFields(value, required, optional = []) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => required.includes(key) || optional.includes(key)) &&
    required.every(key => Object.hasOwn(value, key));
}

const modelFields = ['id', 'enabled', 'thinking'];
const modelLimits = ['contextWindow', 'maxTokens'];

function modelListShape(models) {
  return Array.isArray(models) && models.every(model => objectFields(model, modelFields, modelLimits));
}

function validChange(body) {
  if (typeof body.op !== 'string' || !Object.hasOwn(fieldsByOperation, body.op) ||
      !Number.isSafeInteger(body.revision) || body.revision < 0 ||
      !objectFields(body, ['op', 'revision', ...fieldsByOperation[body.op]])) return false;
  if (Object.hasOwn(body, 'channelId') && typeof body.channelId !== 'string') return false;
  if (Object.hasOwn(body, 'modelId') && typeof body.modelId !== 'string') return false;
  if (body.op === 'createChannel') {
    return objectFields(body.channel, ['name', 'protocol', 'baseUrl', 'key', 'enabled'], ['models']) &&
      (!Object.hasOwn(body.channel, 'models') || modelListShape(body.channel.models));
  }
  if (body.op === 'updateChannel') return objectFields(body.patch, [], ['name', 'protocol', 'baseUrl', 'key', 'enabled']);
  if (body.op === 'createModel') return objectFields(body.model, modelFields, modelLimits);
  if (body.op === 'createModels') return modelListShape(body.models);
  if (body.op === 'updateModel') return objectFields(body.patch, [], modelFields.concat(modelLimits));
  return true;
}

async function discoverModels(body, settingsStore, fetchImpl) {
  const { protocol, channelId } = body;
  const baseUrl = normalizedUrl(body.baseUrl);
  let { key } = body;
  if (key === undefined) {
    const channel = settingsStore.getChannels().find(item => item.id === channelId);
    if (!channel || baseUrl !== normalizedUrl(channel.baseUrl)) {
      throw channelError(422, 'keyRequired', messages.keyRequired);
    }
    key = channel.apiKey;
  } else if (typeof key === 'string') {
    key = key.trim();
  }
  const models = await fetchModelList({ protocol, baseUrl, key }, fetchImpl);
  return { models };
}

export async function handleChannelRoutes({ req, res, json, readWriteBody, settingsStore, discover = false, fetchImpl }) {
  function fail(status, code) {
    return json(res, status, { error: { code, message: messages[code] } });
  }
  try {
    if (req.method === 'GET' && !discover) return json(res, 200, settingsStore.readChannels());
    if (req.method !== 'POST') return fail(404, 'notFound');
    const body = await readWriteBody();
    if (!body) return;
    if (discover) {
      if (!objectFields(body, ['protocol', 'baseUrl'], ['key', 'channelId']) ||
          (Object.hasOwn(body, 'channelId') && typeof body.channelId !== 'string')) return fail(400, 'invalidRequest');
      return json(res, 200, await discoverModels(body, settingsStore, fetchImpl));
    }
    if (!validChange(body)) return fail(400, 'invalidRequest');
    return json(res, 200, settingsStore.saveChannels(body));
  } catch (error) {
    if (error.code === 'channelInUse') {
      return json(res, 409, { error: { code: error.code, message: error.message, usedBy: error.usedBy } });
    }
    if (Object.hasOwn(messages, error.code)) return fail(error.status, error.code);
    return fail(500, 'serviceError');
  }
}
