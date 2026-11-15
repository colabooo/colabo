import { Component, type ReactNode } from "react";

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
      <p>Could not display this deck. You can still save it or open another file.</p>
      <button onClick={this.props.onUndo}>Undo last edit</button>{" "}
      <button onClick={() => this.setState({ failed: false })}>Retry</button>
    </div>;
  }
}
