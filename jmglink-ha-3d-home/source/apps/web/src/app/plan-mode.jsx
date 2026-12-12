import { createModeGesture, fetchDisplayMode, savePlanTheme } from "../domain/display-mode.js";
import { usePlanDevices } from "./plan-device-surface.jsx";
import { a as React } from "../vendor/react.js";
import { planControlRows } from "../../../../packages/schema/src/plan-control-rows.js";
import { planDeviceCommands } from "../domain/plan-device-commands.js";
import "./plan-mode.css";

export function DisplayModeCard({ mode, defaultMode, onChange, onSave }) {
  const gesture = React.useMemo(() => createModeGesture(), []);
  const [notice, setNotice] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => gesture.reset, [gesture]);
  React.useEffect(() => {
    if (!notice || saving) return;
    const timer = setTimeout(() => setNotice(""), 3200);
    return () => clearTimeout(timer);
  }, [notice, saving]);
  async function activate(value, persist) {
    if (saving) return;
    onChange(value, persist);
    if (!persist) return;
    setSaving(true);
    setNotice("正在保存默认模式…");
    try {
      await onSave(value);
      setNotice("默认模式已保存");
    } catch (error) {
      setNotice(error?.message?.startsWith("默认") ? error.message : "保存失败，请再次双击");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="display-mode-card" role="group" aria-label="显示模式">
      <span className="display-mode-heading">
        显示模式
        <small>{defaultMode ? "默认 " + defaultMode.toUpperCase() : "默认值未读取"}</small>
      </span>
      <div>
        {["2d", "3d"].map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            aria-label={value === "2d" ? "2D 平面图" : "3D 立体图"}
            aria-description={(defaultMode === value ? "当前默认模式。" : "") + "单击切换，双击或按 Shift 加回车设为默认"}
            title="单击切换，双击设为默认"
            disabled={saving}
            onClick={(event) => gesture.click(value, event, activate)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.shiftKey) {
                event.preventDefault();
                gesture.reset();
                if (!event.repeat) void activate(value, true);
              }
            }}
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path
                d={
                  value === "2d"
                    ? "M2.5 2.5h15v15h-15zM9 2.5V10H2.5M9 10v3m5-5h3.5"
                    : "M10 1.8 18 6v8l-8 4.2L2 14V6zM2 6l8 4.2L18 6m-8 4.2v8"
                }
              />
            </svg>
            {value.toUpperCase()}
          </button>
        ))}
      </div>
      <small className="display-mode-hint" role="status" aria-live="polite">
        {notice || "单击切换，双击设为默认"}
      </small>
    </div>
  );
}

const origin = window.location.origin;
const channel = "home3d:plan";
function compactEntity({
  entityId,
  name,
  deviceId,
  domain,
  state,
  available,
  attributes = {},
  entityCategory,
  disabledBy,
}) {
  const {
    brightness,
    temperature,
    current_position,
    supported_features,
    supported_color_modes,
    unit_of_measurement,
    device_class,
    entity_category,
    min_temp,
    max_temp,
    target_temp_step,
  } = attributes ?? {};
  return {
    entityId,
    name,
    deviceId,
    domain,
    state,
    available,
    entityCategory,
    disabledBy,
    attributes: {
      brightness,
      temperature,
      current_position,
      supported_features,
      supported_color_modes,
      unit_of_measurement,
      device_class,
      entity_category,
      min_temp,
      max_temp,
      target_temp_step,
    },
  };
}
function send(frame, type, payload) {
  frame.current?.contentWindow?.postMessage({ channel, type, payload }, origin);
}
function availableRows(project, entities, devices, area) {
  const rows = planControlRows(project, Object.values(entities), devices, true);
  if (area.scope === "home") return rows;
  const included = (row) =>
    project.floors[row.floorIndex]?.id === area.floorId &&
    (area.scope === "floor" || row.roomId === area.roomId);
  const external = new Set(rows.filter((r) => !included(r)).map((r) => r.entityId));
  return rows.filter((r) => included(r) && !external.has(r.entityId));
}

export function PlanHome({ store, project, initialArea, onArea, Control, panelEntities }) {
  const frame = React.useRef(null);
  const [generation, setGeneration] = React.useState(0);
  const [choices, setChoices] = React.useState([]);
  const last = React.useRef({});
  const entities = store((s) => s.entities);
  const devices = store((s) => s.devices);
  const online = store((s) => !!s.connection?.connected);
  const gateway = store((s) => s.gatewayConnected);
  const preference = store((s) => s.displayPreference);
  const callbacks = React.useRef({});
  const devicePanel = usePlanDevices({
    store, frame, project, Control, panelEntities, rowsFor: availableRows, notify: message => send(frame, "notice", message)
  });
  callbacks.current = { initialArea, onArea, devicePanel };
  React.useEffect(() => {
    if (generation) send(frame, "display-preference", preference);
  }, [generation, preference]);
  React.useEffect(() => {
    const abort = new AbortController();
    fetch("./api/projects", { signal: abort.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!abort.signal.aborted && Array.isArray(data?.projects))
          setChoices(data.projects.map(({ id, name }) => ({ id, name })));
      })
      .catch(() => {});
    return () => abort.abort();
  }, [project.id]);
  React.useEffect(() => {
    if (!generation) return;
    const prev = last.current;
    const fresh = prev.generation !== generation || project !== prev.project || devices !== prev.devices;
    if (fresh) {
      const { id, version, name, floors, planPanels } = project;
      send(frame, "project", {
        project: { id, version, name, floors, planPanels },
        registry: devices,
        entities: Object.values(entities).map(compactEntity),
        initialArea: callbacks.current.initialArea,
      });
    } else if (entities !== prev.entities) {
      const changed = Object.keys(entities).filter((key) => entities[key] !== prev.entities[key]);
      const removed = Object.keys(prev.entities).filter((key) => !Object.hasOwn(entities, key));
      if (changed.length || removed.length)
        send(frame, "states", { changed: changed.map((k) => compactEntity(entities[k])), removed });
    }
    if (fresh || choices !== prev.choices) send(frame, "choices", choices);
    if (fresh || online !== prev.online || gateway !== prev.gateway)
      send(frame, "connection", { online, gateway });
    last.current = { generation, project, entities, devices, online, gateway, choices };
  }, [generation, project, entities, devices, online, gateway, choices]);

  React.useEffect(() => {
    let area = null,
      active = true,
      busy = false,
      savingTheme = false;
    const receive = async (event) => {
      if (
        !active ||
        !frame.current ||
        event.origin !== origin ||
        event.source !== frame.current.contentWindow ||
        event.data?.channel !== channel
      )
        return;
      const { type, payload } = event.data;
      const current = store.getState();
      if (type === "save-plan-theme") {
        if (savingTheme) return;
        savingTheme = true;
        let error = "";
        try {
          await savePlanTheme(payload?.planTheme, payload?.version, current.updateDisplayPreference);
        } catch (reason) {
          error = reason?.message?.startsWith("其他页面") ? reason.message : "主题色保存失败，请重试。";
        } finally {
          savingTheme = false;
        }
        if (active) send(frame, "plan-theme-result", {
          preference: store.getState().displayPreference, error,
        });
        return;
      }
      if (type === "read-display-preference") {
        const latest = await fetchDisplayMode();
        if (latest) current.updateDisplayPreference(latest);
        if (active) send(frame, "display-preference", store.getState().displayPreference);
        return;
      }
      if (payload?.projectId !== current.project?.id) return;
      if (type === "area") {
        const { scope, floorId, roomId } = payload;
        const floor = current.project.floors.find((f) => f.id === floorId);
        if (
          !["home", "floor", "room"].includes(scope) ||
          (!floor && scope !== "home") ||
          (scope === "room" && !floor.rooms.some((r) => r.id === roomId))
        )
          return;
        area = { scope, floorId, roomId };
        callbacks.current.devicePanel.areaChanged(area);
        callbacks.current.onArea(area);
        return;
      }
      if (type === "dismiss-device") {
        if (area && payload.version === current.project.version) callbacks.current.devicePanel.close();
        return;
      }
      if (type === "inspect") {
        callbacks.current.devicePanel.inspect(current,area,payload);
        return;
      }
      if (type === "project") {
        try {
          if (!last.current.choices?.some((p) => p.id === payload.id)) throw Error("请选择已有户型");
          await current.viewProject(payload.id);
        } catch (error) {
          send(frame, "notice", error.message);
        }
        return;
      }
      if (type !== "control" || !area) return;
      if (busy) {
        send(frame, "notice", "上一条操作还在处理中");
        return;
      }
      busy = true;
      let sent = 0;
      try {
        if (!current.connection?.connected || !current.gatewayConnected)
          throw Error("请先连接 Home Assistant");
        if (current.project.version !== payload.version) throw Error("户型已更新，请重新选择设备");
        const rows = availableRows(current.project, current.entities, current.devices, area);
        const commands = planDeviceCommands(payload.updates, current.entities, rows);
        for (const command of commands) {
          const next = store.getState();
          if (
            !active ||
            next.project !== current.project ||
            !next.connection?.connected ||
            !next.gatewayConnected
          )
            throw Error("连接或户型已变化，后续操作已停止");
          await next.act(command);
          sent++;
        }
        if (active) send(frame, "notice", "已发送操作，设备状态以实际回报为准");
      } catch (error) {
        if (active)
          send(
            frame,
            "notice",
            (sent ? "已发送 " + sent + " 条指令，" : "") + (error.message || "操作失败"),
          );
      } finally {
        busy = false;
      }
    };
    window.addEventListener("message", receive);
    return () => {
      active = false;
      window.removeEventListener("message", receive);
    };
  }, [store]);
  return (
    <>
    <iframe
      ref={frame}
      className="home-plan-frame"
      title="2D 平面图"
      src="./plan2d.html"
      onLoad={() => { devicePanel.close(); setGeneration((n) => n + 1); }}
    />
    {devicePanel.pane}
    </>
  );
}
