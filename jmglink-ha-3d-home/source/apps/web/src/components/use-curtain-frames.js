import { a as React } from "../vendor/react.js";
import { b as useFrame, u as useThree } from "../vendor/three.js";
import { resolveCurtainMotion } from "../../../../packages/schema/src/curtain-track.js";
import { createCurtainMotion } from "../domain/curtain-motion.js";
import { canResumeCurtainCommand, lastCurtainCommand, subscribeCurtainCommands } from "../domain/curtain-command-feed.js";

export function useCurtainFrames(device, entity, draw) {
  const entityId = device?.entityId;
  const accepted = React.useSyncExternalStore(subscribeCurtainCommands, () => lastCurtainCommand(entityId));
  const preview = entity != null && Object.hasOwn(entity, "previewCurtainCommand");
  const command = preview ? entity.previewCurtainCommand : accepted;
  const { feedbackMode, travelSeconds } = resolveCurtainMotion(device);
  const view = React.useMemo(() => ({
    motion: createCurtainMotion({feedbackMode, travelSeconds}),
    commandId: null,
    initialized: false,
  }), [entityId, feedbackMode, travelSeconds, preview]);
  const { invalidate } = useThree();
  const state = entity?.state ?? "unavailable";
  const position = entity?.attributes?.current_position;
  const updatedAt = entity?.lastUpdated;
  React.useLayoutEffect(() => {
    const now = performance.now();
    if (command && command.id !== view.commandId) {
      view.commandId = command.id;
      if (view.initialized || canResumeCurtainCommand(command, now, travelSeconds)) {
        view.motion.report(command.before, command.receivedAt);
        view.motion.command(command.target, command.receivedAt);
      }
    }
    view.initialized = true;
    view.motion.report({ state, position, updatedAt }, now);
    invalidate();
  }, [view, command, state, position, updatedAt, travelSeconds, invalidate]);

  useFrame(() => {
    const now = performance.now();
    const shown = view.motion.positionAt(now);
    if (shown !== null) draw(shown);
    if (view.motion.isMoving(now)) invalidate();
  });
}
