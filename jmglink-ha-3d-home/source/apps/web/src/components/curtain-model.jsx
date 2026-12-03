import { a as React } from "../vendor/react.js";
import { createCurtainModel } from "../domain/curtain-model.js";
import { useCurtainFrames } from "./use-curtain-frames.js";

export default function CurtainTrackModel({
  track,
  entity,
  device,
  unavailable = false,
  color,
}) {
  const current = React.useRef(0);
  const key = JSON.stringify(track);
  const model = React.useMemo(
    () =>
      createCurtainModel(track, {
        position: current.current,
        unavailable,
        color,
      }),
    [key, unavailable, color],
  );
  React.useEffect(() => () => model.dispose(), [model]);
  useCurtainFrames(device, entity, position => {
    if (position === current.current) return;
    current.current = position;
    model.update(position);
  });
  return <primitive object={model.group} dispose={null} />;
}
