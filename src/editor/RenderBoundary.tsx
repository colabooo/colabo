import { Component, type ReactNode } from "react";
import { t } from "../i18n";

type Props = { children: ReactNode; resetKey: unknown; onUndo: () => void };

export class RenderBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous: Props) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div role="alert" style={{ gridColumn: "1 / -1", padding: 24 }}>
      <p>{t("renderFailed")}</p>
      <button onClick={this.props.onUndo}>{t("undoLastEdit")}</button>{" "}
      <button onClick={() => this.setState({ failed: false })}>{t("retry")}</button>
    </div>;
  }
}
