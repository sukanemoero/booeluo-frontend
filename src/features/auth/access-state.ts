/** Distinct authentication & authorization state classification (S03).
 * Never infer identity from 403 alone, and never infer budget exhaustion from 429 alone. */
export type AccessEvidence = Readonly<{
  authenticated: boolean | null;
  expired?: boolean;
  stepUp?: boolean;
  status?: number;
  canWrite?: boolean;
  quota?: boolean;
}>;

export type AccessState =
  | 'login'
  | 'expired'
  | 'step_up'
  | 'denied'
  | 'unknown'
  | 'unavailable'
  | 'read_only'
  | 'budget'
  | 'write';

export function classifyAccessState(e: AccessEvidence): AccessState {
  if (e.expired) return 'expired';
  if (e.authenticated === false) return 'login';
  if (e.status !== undefined && (e.status === 0 || e.status >= 500)) return 'unavailable';
  if (e.authenticated !== true) return 'unknown';
  if (e.stepUp) return 'step_up';
  if (e.quota) return 'budget';
  if (e.status === 403) return 'denied';
  if (e.status === 401 || e.status === 429 || (e.status !== undefined && (e.status < 200 || e.status >= 300))) {
    return 'unknown';
  }
  return e.canWrite === true ? 'write' : e.canWrite === false ? 'read_only' : 'unknown';
}

export type AccessGuidance = Readonly<{
  state: AccessState;
  title: string;
  description: string;
  nextStepLabel: string;
  tone: 'good' | 'neutral' | 'warning' | 'danger' | 'disabled';
}>;

const GUIDANCE: Readonly<Record<AccessState, AccessGuidance>> = {
  login: {
    state: 'login',
    title: '尚未登入',
    description: '請先登入帳號，以查看您的個人資料與受授權資源。',
    nextStepLabel: '前往登入',
    tone: 'neutral',
  },
  expired: {
    state: 'expired',
    title: '登入已逾時',
    description: '目前的工作階段已過期，請重新登入後再繼續操作。',
    nextStepLabel: '重新登入',
    tone: 'warning',
  },
  step_up: {
    state: 'step_up',
    title: '需要再次驗證',
    description: '這項操作需要較高安全等級的驗證，請完成再次驗證後再試。',
    nextStepLabel: '再次驗證',
    tone: 'warning',
  },
  denied: {
    state: 'denied',
    title: '權限不足',
    description: '已登入，但目前帳號沒有執行此操作的權限。',
    nextStepLabel: '聯絡管理員或返回上一頁',
    tone: 'danger',
  },
  unknown: {
    state: 'unknown',
    title: '權限狀態待確認',
    description: '無法單憑回應狀態判定帳號身分或額度，請重新檢查連線與工作階段。',
    nextStepLabel: '重新檢查狀態',
    tone: 'neutral',
  },
  unavailable: {
    state: 'unavailable',
    title: '服務暫時不可用',
    description: '後端服務目前沒有回應或發生錯誤，請稍後再試。',
    nextStepLabel: '重新連線',
    tone: 'danger',
  },
  read_only: {
    state: 'read_only',
    title: '目前為唯讀模式',
    description: '您可以瀏覽有權限的資料，但目前沒有寫入權限。',
    nextStepLabel: '僅供檢視',
    tone: 'disabled',
  },
  budget: {
    state: 'budget',
    title: '可用預算不足',
    description: '已達目前帳戶的預算或額度上限，請先調整預算或等待額度恢復。',
    nextStepLabel: '前往預算管理',
    tone: 'warning',
  },
  write: {
    state: 'write',
    title: '可讀寫',
    description: '已確認目前帳號具備寫入權限（每次送出仍由伺服器驗證）。',
    nextStepLabel: '繼續操作',
    tone: 'good',
  },
};

export function accessStateGuidance(state: AccessState): AccessGuidance {
  return GUIDANCE[state];
}
