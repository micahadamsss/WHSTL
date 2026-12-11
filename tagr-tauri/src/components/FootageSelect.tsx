import { Button, Flex, Text } from "@radix-ui/themes";
import { GlassPanel } from "./GlassPanel";
import { isTauri } from "../lib/tauriEnv";
import "./panel-button.css";

type FootageSelectProps = {
  folderPath: string | null;
  loading: boolean;
  error: string | null;
  onPickFolder: () => void;
};

function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function FootageSelect({
  folderPath,
  loading,
  error,
  onPickFolder,
}: FootageSelectProps) {
  const label = loading ? "Scanning…" : folderPath ? folderName(folderPath) : "Choose folder…";

  return (
    <GlassPanel>
      <Flex direction="column" gap="2">
        <div className="footage-select__title">
          <span className="section-label">Footage select</span>
        </div>
        <Button
          size="2"
          variant="outline"
          color="gray"
          className={folderPath ? "panel-button panel-button--active" : "panel-button"}
          title={folderPath ?? undefined}
          onClick={() => void onPickFolder()}
          disabled={loading || !isTauri()}
        >
          <span className="panel-button__label">{label}</span>
        </Button>
        {error && (
          <Text size="1" color="red">
            {error}
          </Text>
        )}
      </Flex>
    </GlassPanel>
  );
}
