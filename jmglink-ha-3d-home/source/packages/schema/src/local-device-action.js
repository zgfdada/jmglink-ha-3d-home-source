export function applyLocalAction(entity, action) {
    if (action.type === "toggle") {
      if (entity.domain !== "cover")
        return { ...entity, state: entity.state === "on" ? "off" : "on" };
      const open =
        entity.state === "open" ||
        Number(entity.attributes.current_position ?? 0) > 0;
      return {
        ...entity,
        state: open ? "closed" : "open",
        attributes: { ...entity.attributes, current_position: open ? 0 : 100 },
      };
    }
    if (action.type === "turn_on")
      return entity.domain === "cover"
        ? {
            ...entity,
            state: "open",
            attributes: { ...entity.attributes, current_position: 100 },
          }
        : { ...entity, state: "on" };
    if (action.type === "turn_off")
      return entity.domain === "cover"
        ? {
            ...entity,
            state: "closed",
            attributes: { ...entity.attributes, current_position: 0 },
          }
        : { ...entity, state: "off" };
    if (action.type === "set_brightness")
      return {
        ...entity,
        state: "on",
        attributes: { ...entity.attributes, brightness: action.brightness },
      };
    if (action.type === "set_color_temperature")
      return {
        ...entity,
        state: "on",
        attributes: {
          ...entity.attributes,
          color_temp_kelvin: action.colorTempKelvin,
          color_mode: "color_temp",
        },
      };
    if (action.type === "set_rgb_color")
      return {
        ...entity,
        state: "on",
        attributes: {
          ...entity.attributes,
          rgb_color: action.rgbColor,
          color_mode: "rgb",
        },
      };
    if (action.type === "set_cover_position")
      return {
        ...entity,
        state: action.position > 0 ? "open" : "closed",
        attributes: { ...entity.attributes, current_position: action.position },
      };
    if (action.type === "set_temperature")
      return {
        ...entity,
        attributes: { ...entity.attributes, temperature: action.temperature },
      };
    if (action.type === "set_hvac_mode")
      return { ...entity, state: action.mode };
    if (action.type === "set_fan_percentage")
      return {
        ...entity,
        attributes: { ...entity.attributes, percentage: action.percentage },
      };
    if (action.type === "select_option")
      return { ...entity, state: String(action.option) };
    if (action.type === "set_value")
      return { ...entity, state: String(action.value) };
    if (action.type === "press")
      return {
        ...entity,
        state: new Date().toISOString(),
        lastChanged: new Date().toISOString(),
      };
    return entity;
  }
