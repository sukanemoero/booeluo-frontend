import type { CapabilityDefinition } from '../../core/capabilities.ts';
export function uploadCapabilities(enabled: boolean, analysisEnabled: boolean, liveTransport: boolean): readonly CapabilityDefinition[] {
  return [
    { id: 'upload.workspace', label: '上傳中心', configured: enabled, implemented: true },
    { id: 'upload.transfer', label: '檔案傳輸', configured: enabled, implemented: true, dependency: 'processing' },
    { id: 'upload.semantic-plan', label: '上傳後 AI 分析', configured: enabled && analysisEnabled, implemented: true, dependency: 'upload-ai-plan' },
    { id: 'upload.metadata', label: '上傳時設定標籤與來源', configured: enabled, implemented: !liveTransport },
  ];
}
