import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Chrome,
  Copy,
  Download,
  MessageCircle,
  Radio,
  RefreshCw,
  Share2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { parseImportedState } from "../engine/liveBridge";
import { clearCalibrationMemory, getCalibrationSummary } from "../engine/liveCalibration";
import {
  APP_VERSION,
  getInstallChannel,
  resolveUpdateBaseUrl,
  type UpdateCheckResult,
} from "../engine/updater";
import type { PlayerState } from "../engine/types";

interface Props {
  open: boolean;
  onClose: () => void;
  player: PlayerState;
  inExt: boolean;
  updateInfo?: UpdateCheckResult | null;
  onCheckUpdates?: () => Promise<UpdateCheckResult | null>;
  onReloadApp?: (version: string) => Promise<void> | void;
  onImportState: (state: PlayerState) => void;
  onResetDemo: () => void;
  onResumeLive: () => void;
}

export const ConnectModal: React.FC<Props> = ({
  open,
  onClose,
  player,
  inExt,
  updateInfo,
  onCheckUpdates,
  onReloadApp,
  onImportState,
  onResetDemo,
  onResumeLive,
}) => {
  const [jsonText, setJsonText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [calSummary, setCalSummary] = useState(() => getCalibrationSummary());
  const copyTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);
  const inviteTimerRef = useRef<number | null>(null);

  const shareBaseUrl = resolveUpdateBaseUrl();
  const shareUrl = shareBaseUrl ? `${shareBaseUrl}/` : "";
  const userscriptUrl = shareBaseUrl ? `${shareBaseUrl}/pokehunt-analyzer.user.js` : "";
  const extZipUrl = shareBaseUrl ? `${shareBaseUrl}/pokehunt-analyzer-extension.zip` : "";
  const channel = getInstallChannel();

  useEffect(() => {
    if (open) {
      setCalSummary(getCalibrationSummary());
    } else {
      setJsonText("");
      setError(null);
      setCopied(false);
      setCopiedShare(false);
      setCopiedInvite(false);
    }
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      if (inviteTimerRef.current !== null) window.clearTimeout(inviteTimerRef.current);
    };
  }, [open]);

  if (!open) return null;

  const handleImport = () => {
    const parsed = parseImportedState(jsonText);
    if (!parsed) {
      setError("JSON inválido. Cole um snapshot exportado pela extensão ou um JSON válido de estado.");
      return;
    }
    setError(null);
    setJsonText("");
    onImportState(parsed);
    onClose();
  };

  const copyTextSafe = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.cssText = "position:fixed;left:-9999px;top:0;";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
      } catch {
        return false;
      }
    }
  };

  const handleCopyCurrent = async () => {
    const payload = JSON.stringify(player, null, 2);
    const ok = await copyTextSafe(payload);
    if (ok) {
      setError(null);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } else {
      setError("Não foi possível copiar automaticamente — selecione e copie manualmente.");
    }
  };

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    const ok = await copyTextSafe(shareUrl);
    if (ok) {
      setCopiedShare(true);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setCopiedShare(false), 2200);
    }
  };

  const handleCopyInviteMessage = async () => {
    if (!shareUrl) return;
    const invite = [
      `🔥 PokéHunt Analyzer v${APP_VERSION} (100% grátis + somente leitura, sem automação!)`,
      `Analisa sua conta ao vivo dentro das regras do jogo: melhor caçada (erro ~3,5%), Nota 0–10 + Radar de IVs, Tier List por Nível, 300 lutas em Ginásios/Liga, dicas de Poções/Pokébolas e Análise de Mercado!`,
      ``,
      `👉 Instale em 30s (Tampermonkey ou Extensão): ${shareUrl}`,
      `💡 Dica: no Chrome/Edge ative "Permitir scripts de usuário" nas configurações do Tampermonkey e use Alt+A no jogo!`,
    ].join("\n");
    const ok = await copyTextSafe(invite);
    if (ok) {
      setCopiedInvite(true);
      if (inviteTimerRef.current !== null) window.clearTimeout(inviteTimerRef.current);
      inviteTimerRef.current = window.setTimeout(() => setCopiedInvite(false), 2500);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-slate-950">
              Conectar & Compartilhar PokéHunt Analyzer
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              100% somente leitura (dicas e simulador — zero automação no jogo). Sincronize sua conta
              real de <strong>pokehunt.com.br/game</strong> ao vivo ou mande o link pros seus amigos.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Share with Friends & Auto-Update Status */}
        <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-950">
              <Share2 className="h-4 w-4 text-emerald-600" />
              Compartilhar com amigos & Auto-Update (v{APP_VERSION})
            </div>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
              {channel === "userscript"
                ? "Tampermonkey · Auto-Update"
                : channel === "extension"
                  ? "Extensão Chrome/Edge"
                  : "Web"}
            </span>
          </div>

          {shareUrl ? (
            <div className="mt-2.5 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700">
                  {shareUrl}
                </code>
                <button
                  onClick={handleCopyShareLink}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  {copiedShare ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedShare ? "Link copiado!" : "Copiar link"}
                </button>
                <button
                  onClick={handleCopyInviteMessage}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  {copiedInvite ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <MessageCircle className="h-3.5 w-3.5" />
                  )}
                  {copiedInvite ? "Convite copiado!" : "Copiar convite (WhatsApp / Discord)"}
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-emerald-900">
              Publique grátis no GitHub Pages rodando{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono">npm run publish:gh</code> para
              gerar o link de 1 clique com atualizações automáticas pros seus amigos.
            </p>
          )}

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-emerald-900/90">
              {updateInfo?.hasUpdate
                ? `Nova versão v${updateInfo.latestVersion} disponível!`
                : "Quem instala pelo link via Tampermonkey recebe atualizações sozinho (atalho Alt+A no jogo)."}
            </span>
            <div className="flex items-center gap-2">
              {updateInfo?.hasUpdate &&
                (updateInfo.canInPlaceReload && onReloadApp ? (
                  <button
                    onClick={() => onReloadApp(updateInfo.latestVersion)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Aplicar v{updateInfo.latestVersion} agora
                  </button>
                ) : updateInfo.actionUrl ? (
                  <a
                    href={updateInfo.actionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
                  >
                    <Download className="h-3 w-3" />
                    Atualizar v{updateInfo.latestVersion}
                  </a>
                ) : null)}
              {onCheckUpdates && (
                <button
                  disabled={checkingUpdate}
                  onClick={async () => {
                    setCheckingUpdate(true);
                    try {
                      await onCheckUpdates();
                    } finally {
                      setCheckingUpdate(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${checkingUpdate ? "animate-spin" : ""}`} />
                  Checar atualização
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Option 1: Tampermonkey 1-Click Auto-Update (aligned with Landing Page!) */}
        <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-blue-950">
              <Zap className="h-4 w-4 text-blue-600" />
              Opção 1 (Recomendada): Tampermonkey — 1 Clique + Auto-Update
            </div>
            {userscriptUrl && (
              <a
                href={userscriptUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
              >
                <Zap className="h-3 w-3" />
                Instalar script
              </a>
            )}
          </div>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-blue-950">
            <li>
              Instale o <strong>Tampermonkey</strong> (ou Violentmonkey) no Chrome, Edge, Brave ou Firefox.
            </li>
            <li>
              No Chrome/Edge: abra <code className="rounded bg-white px-1 py-0.5 font-mono">chrome://extensions</code> → Detalhes do Tampermonkey → ative{" "}
              <strong>Permitir scripts de usuário</strong>.
            </li>
            <li>
              Clique em <strong>Instalar script</strong> (ou abra o link de convite acima) e dê <strong>F5</strong> em{" "}
              <code className="rounded bg-white px-1 py-0.5 font-mono">pokehunt.com.br/game</code>.
            </li>
          </ol>
        </div>

        {/* Option 2: Chrome / Edge Extension (.zip) */}
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Chrome className="h-4 w-4 text-slate-600" />
              Opção 2: Extensão Chrome / Edge (.zip, sem Tampermonkey)
            </div>
            {extZipUrl && (
              <a
                href={extZipUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
              >
                <Download className="h-3 w-3" />
                Baixar .zip
              </a>
            )}
          </div>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-slate-700">
            <li>
              Extraia o <code className="rounded bg-white px-1 py-0.5 font-mono">.zip</code> (ou use a pasta{" "}
              <code className="rounded bg-white px-1 py-0.5 font-mono">dist-extension</code>), abra{" "}
              <code className="rounded bg-white px-1 py-0.5 font-mono">chrome://extensions</code> e ative o{" "}
              <strong>Modo do desenvolvedor</strong>.
            </li>
            <li>
              Clique em <strong>Carregar sem compactação</strong> e recarregue{" "}
              <code className="rounded bg-white px-1 py-0.5 font-mono">pokehunt.com.br/game</code> (use{" "}
              <code className="rounded bg-white px-1 py-0.5 font-mono">Alt+A</code> para abrir/fechar).
            </li>
          </ol>
        </div>

        {/* Option 3: Manual JSON Import / Export */}
        <div className="mt-5">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <Upload className="h-4 w-4 text-slate-500" />
            Backup / Importar Snapshot JSON
          </label>
          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            rows={4}
            placeholder='Cole aqui o JSON copiado pelo botão "Copiar JSON atual"...'
            className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
          />
          {error && <p className="mt-1.5 text-xs font-semibold text-rose-600">{error}</p>}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleImport}
                disabled={!jsonText.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                Importar dados
              </button>
              <button
                onClick={handleCopyCurrent}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copiado!" : "Copiar JSON atual"}
              </button>
            </div>

            <div className="flex items-center gap-3">
              {calSummary.huntsCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearCalibrationMemory();
                    setCalSummary({ huntsCount: 0, totalMinutes: 0 });
                  }}
                  title="Apaga a memória local de calibração salva apenas neste navegador"
                  className="text-xs font-semibold text-teal-700 hover:text-rose-600"
                >
                  Limpar calibração ({calSummary.huntsCount} caç. · {calSummary.totalMinutes}m)
                </button>
              )}
              {inExt && player.source !== "live" && (
                <button
                  onClick={() => {
                    onResumeLive();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-800"
                >
                  <Radio className="h-3.5 w-3.5" />
                  Voltar ao Vivo
                </button>
              )}
              {player.source !== "demo" && (
                <button
                  onClick={() => {
                    onResetDemo();
                    onClose();
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Voltar para conta Demo
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
