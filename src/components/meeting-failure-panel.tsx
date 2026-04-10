import {
  parseFailureReason,
  getFailureCopy,
  getRecoveryHint,
  sanitizeDisplayMessage,
} from "@/lib/failure-reason";
import type { MeetingAccessRole } from "@/generated/prisma/client";

interface MeetingFailurePanelProps {
  failureReason: string | null;
  hasAudio: boolean;
  segmentCount: number;
  viewerRole: MeetingAccessRole;
}

export function MeetingFailurePanel({
  failureReason,
  hasAudio,
  segmentCount,
  viewerRole,
}: MeetingFailurePanelProps) {
  const { code, message } = parseFailureReason(failureReason);
  const copy = getFailureCopy(code);
  const hint = getRecoveryHint(code, hasAudio, segmentCount);

  return (
    <div className="mt-6 rounded-2xl bg-red-50/50 px-5 py-4 ring-1 ring-red-200/60">
      <p className="text-[13px] font-medium text-red-700">{copy.headline}</p>
      <p className="mt-1 text-[13px] text-red-600/80">{copy.detail}</p>

      {(code === "bot_error" || code === "unknown") && message !== copy.detail && (
        <p className="mt-2 font-mono text-[11px] text-red-400 break-all">
          {sanitizeDisplayMessage(message)}
        </p>
      )}

      {viewerRole === "Owner" && hint !== "none" && (
        <p className="mt-3 text-[12px] text-red-500">
          {hint === "resubmit" &&
            "Yeni bir kayıt oturumu başlatmak için toplantıyı tekrar gönderin."}
          {hint === "reprocess" &&
            "Transkripti yeniden oluşturmak için aşağıdaki butonu kullanın."}
          {hint === "reanalyze" &&
            "Analizi yeniden denemek için aşağıdaki butonu kullanın."}
        </p>
      )}
    </div>
  );
}
