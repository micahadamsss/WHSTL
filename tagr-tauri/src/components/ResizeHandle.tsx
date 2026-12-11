import { PanelResizeHandle } from "react-resizable-panels";
import "./resize-handle.css";

type ResizeHandleProps = {
  /** Axis the handle drags along: "x" sits between columns, "y" between rows. */
  axis: "x" | "y";
};

export function ResizeHandle({ axis }: ResizeHandleProps) {
  return <PanelResizeHandle className={`resize-handle resize-handle--${axis}`} />;
}
