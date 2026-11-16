import { Icon } from "./Icon";
import { t } from "../i18n";
import { useRef, useState, type ReactNode } from "react";
import { startPresenting } from "../present/Presenter";
import { ExportMenu, type Status } from "./ExportMenu";
import { useStore } from "./store";
import { AvatarStack } from "./AvatarStack";
import { useMenu } from "./useMenu";
import { shortcutLabel } from "../env";

type Props = { error: string | null; recoveryError: string | null; onDismissError?: () => void; onDismissRecoveryError?: () => void; onDiscardRecovery: () => void; onSave: () => void; onSaveAs: () => void; onOpen: () => void; run: (f: () => Promise<void>) => void };

// Some messages are also returned to agents, which read English (readImagePath, fontWarning); the user
// sees them in the UI language. Anything else is shown as is.
export function localizeNotice(message: string): string {
  const notImage = /^not an image: (.*)$/s.exec(message);
  if (notImage) return t("notAnImage", { path: notImage[1] });
  if (message.startsWith("invalid image")) return t("invalidImage");
  const fonts = /^Fonts not embedded: (.*)\. PCs without them will substitute another font\.$/s.exec(message);
  if (fonts) return t("fontsNotEmbedded", { fonts: fonts[1] });
  return message;
}

function ErrorCard({ text, onDismiss, children }: { text: string; onDismiss?: () => void; children?: ReactNode }) {
  return (
    <span className="error" role="alert">
      <span className="notice-text" title={text}>{text}</span>
      {children}
      {onDismiss && <button className="dismiss" aria-label={t("dismiss")} title={t("dismiss")} onClick={onDismiss}>×</button>}
    </span>
  );
}

function FileMenu({ onOpen, onSave, onSaveAs, onExport }: { onOpen: () => void; onSave: () => void; onSaveAs: () => void; onExport: () => void }) {
  const { open, setOpen, close, wrapper, trigger, list } = useMenu();
  const item = (label: string, action: () => void, shortcut?: string, nativeDialog = true) => (
    <button data-native-action={nativeDialog || undefined} role="menuitem" tabIndex={-1} onClick={() => { if (nativeDialog) close(); else setOpen(false); action(); }}>
      <span className="label">{label}</span>
      {shortcut && <span className="shortcut">{shortcut}</span>}
    </button>
  );
  return (
    <div className="menu file-menu" {...wrapper}>
      <button {...trigger} aria-label={t("fileMenu")} title={t("fileMenu")}><Icon name="menu" /></button>
      {open && (
        <div className="menu-list" {...list}>
          {item(t("open"), onOpen, shortcutLabel("O"))}
          {item(t("save"), onSave, shortcutLabel("S"))}
          {item(t("saveAs"), onSaveAs, shortcutLabel("S", true))}
          <div role="separator" />
          {item(t("exportEllipsis"), onExport, undefined, false)}
        </div>
      )}
    </div>
  );
}

export function TopBar({ error, recoveryError, onDismissError, onDismissRecoveryError, onDiscardRecovery, onSave, onSaveAs, onOpen, run }: Props) {
  const [status, setStatus] = useState<Status>(null);
  const bar = useRef<HTMLDivElement>(null);
  const filePath = useStore((s) => s.filePath);
  const dirty = useStore((s) => s.dirty);
  const name = filePath?.split(/[\\/]/).pop() ?? t("untitled");
  return (
    <div className="topbar" ref={bar}>
      <FileMenu onOpen={onOpen} onSave={onSave} onSaveAs={onSaveAs} onExport={() => bar.current?.querySelector<HTMLButtonElement>(".export-menu > button")?.click()} />
      <div className="document-info">
        <span className="title" title={filePath ?? name}>{name}</span>
        {dirty && <span className="dirty-dot" aria-hidden>●</span>}
        <span className="save-state" role="status">{dirty ? t("unsavedChanges") : filePath ? t("saved") : t("notSavedYet")}</span>
      </div>
      <div className="notifications" aria-live="polite">
      {error && <ErrorCard text={localizeNotice(error)} onDismiss={onDismissError} />}
      {recoveryError && <ErrorCard text={recoveryError} onDismiss={onDismissRecoveryError}><button data-native-action onClick={onDiscardRecovery}>{t("discardStoredRecovery")}</button></ErrorCard>}
      {status && (
        <span className="status" role="status" title={status.warning ? localizeNotice(status.warning) : undefined}>
          {status.text}
          {status.warning && <small>{localizeNotice(status.warning)}</small>}
        </span>
      )}
      </div>
      <div className="spacer" />
      <AvatarStack />
      <button onClick={startPresenting}><Icon name="play" />{t("present")}</button>
      <ExportMenu run={run} setStatus={setStatus} />
    </div>
  );
}
