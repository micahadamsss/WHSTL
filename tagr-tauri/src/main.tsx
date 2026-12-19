import React from "react";
import ReactDOM from "react-dom/client";
import { Theme } from "@radix-ui/themes";
import App from "./App";
import { useAppearance } from "./lib/appearance";
import "@radix-ui/themes/styles.css";
import "./styles/global.css";

function Root() {
  const { scheme, radixAccent } = useAppearance();
  return (
    <Theme
      appearance={scheme}
      accentColor={radixAccent}
      grayColor="gray"
      radius="large"
      hasBackground={false}
    >
      <App />
    </Theme>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);