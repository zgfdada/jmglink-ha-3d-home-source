export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Material = {
    id: string;
    name: string;
    color: string;
    roughness?: number;
    metalness?: number;
};
export type Asset = {
    id: string;
    type: "image" | "model" | "texture";
    name: string;
    url: string;
    metadata?: Record<string, unknown>;
};
export type Wall = {
    id: string;
    start: Vec2;
    end: Vec2;
    thickness: number;
    height: number;
    materialId?: string;
    virtual?: boolean;
    /** @deprecated Legacy name retained when importing older projects. */
    transparent?: boolean;
};
export type CapabilityType = "environment" | "lighting" | "shade" | "security";
export type EntityAggregation = "avg" | "min" | "max" | "latest";
export type EntityBinding = {
    entityIds: string[];
    aggregation?: EntityAggregation;
};
export type EnvironmentBindingRole = "temperature" | "humidity" | "pm25" | "co2" | "voc" | "illuminance";
export type LightingBindingRole = "main" | "ambient" | "scene";
export type ShadeBindingRole = "curtain" | "blind";
export type SecurityBindingRole = "motion" | "presence" | "doorWindow" | "camera" | "lock" | "alarm";
export type RoomCapabilityBindings = {
    environment?: Partial<Record<EnvironmentBindingRole, EntityBinding>>;
    lighting?: Partial<Record<LightingBindingRole, EntityBinding>>;
    shade?: Partial<Record<ShadeBindingRole, EntityBinding>>;
    security?: Partial<Record<SecurityBindingRole, EntityBinding>>;
};
export type TiledFloorMaterialId = "wood" | "ceramic" | "stone" | "terrazzo";
export type FloorMaterialId = TiledFloorMaterialId | "selfLeveling";
export type FloorPattern = "straight" | "staggered" | "herringbone" | "chevron";
export type TiledFloorSettings = {
    style: string;
    textureId?: string;
    /** Clockwise in plan around the project origin, in degrees. Older projects default to zero. */
    rotationDeg?: number;
    lengthCm: number;
    widthCm: number;
    pattern?: FloorPattern;
};
export type SeamlessFloorSettings = { style: string; textureId?: string; lengthCm?: never; widthCm?: never; pattern?: never; rotationDeg?: never };
export type FloorMaterialSettings = TiledFloorSettings | SeamlessFloorSettings;
export type FloorFinish = ((TiledFloorSettings & { material: TiledFloorMaterialId }) |
    (SeamlessFloorSettings & { material: "selfLeveling" })) & {
    materialSettings?: Partial<Record<TiledFloorMaterialId, TiledFloorSettings>> & { selfLeveling?: SeamlessFloorSettings };
};
export type Room = {
    id: string;
    name: string;
    polygon: Vec2[];
    floorMaterialId?: string;
    floorFinish?: FloorFinish;
    ceilingMaterialId?: string;
    haAreaId?: string;
    bindings?: RoomCapabilityBindings;
};
export type WindowStyle = "standard" | "floor_to_ceiling";
export type DoorSwing = "inward" | "outward";
export type DoorHinge = "start" | "end";
export type Opening = {
    id: string;
    type: "door" | "window";
    entityId?: string;
    wallId: string;
    offset: number;
    width: number;
    height: number;
    bottom: number;
    windowStyle: WindowStyle;
    hasLeaf: boolean;
    swing: DoorSwing;
    hinge: DoorHinge;
};
export type LightStripShape = "line" | "ring";
export type LightStripPath = {
    shape: LightStripShape;
    points: Vec2[];
};
export type DeviceFocusView = { mode: "auto" } | {
    version: 1;
    mode: "auto" | "saved";
    positionOffset: Vec3;
    targetOffset: Vec3;
    fov: number;
    zoom: number;
};
export type SwitchLightFixture = {
    focusView?: DeviceFocusView;
    id: string;
    label?: string;
    roomId?: string;
    position: Vec3;
    rotation?: Vec3;
    scale?: Vec3;
    modelId?: string;
};
export type DevicePlacement = {
    focusView?: DeviceFocusView;
    id: string;
    entityId: string;
    curtainMotion?: { feedbackMode: "reported" | "estimated"; travelSeconds: number };
    kind: "light" | "switch" | "cover" | "climate" | "sensor" | "binary_sensor" | "camera" | "lock" | "fan" | "media_player" | "alarm_control_panel" | "vacuum" | "custom";
    floorId: string;
    roomId?: string;
    position: Vec3;
    rotation: Vec3;
    scale?: Vec3;
    modelId?: string;
    icon?: string;
    lightStrip?: LightStripPath;
    controlledLightFixtures?: SwitchLightFixture[];
    verticalReference?: VerticalReference;
};
export type VerticalReference = {
    targetType: "floor" | "ceiling" | "device" | "furniture";
    targetId?: string;
    surface: "bottom" | "top";
    offset: number;
};
export type FurnitureKind = "sofa" | "bed" | "dining_table" | "desk" | "cabinet" | "kitchen_island" | "coffee_table" | "side_table" | "wash_basin" | "vanity_mirror_cabinet" | "shower_enclosure" | "shower_fixture" | "toilet" | "water_heater" | "squat_toilet" | "gas_stove" | "custom_model";
export type CabinetSegment = {
    id: string;
    start: Vec2;
    end: Vec2;
    /** Whether this boundary edge carries the visible cabinet door/front treatment. */
    isDoorFront?: boolean;
};
export type CabinetStyle = "base" | "tall" | "tv" | "shelf" | "sideboard" | "shoe" | "bedside" | "segmented";
export type CabinetFinishMaterial = "matte" | "wood" | "lacquer" | "metal";
export type CabinetFinishStyle = "minimalist" | "nordic" | "walnut" | "fluted" | "shaker" | "cream" | "industrial" | "heritage";
export type CabinetPartFinish = {
    style?: CabinetFinishStyle;
    textureId?: string;
    color?: string;
    /** Retained for earlier cabinets that only override the finish material. */
    material?: CabinetFinishMaterial;
};
export type CabinetFinishes = { body?: CabinetPartFinish; doors?: CabinetPartFinish };
export type FurniturePlacement = {
    id: string;
    kind: FurnitureKind;
    floorId: string;
    roomId?: string;
    position: Vec2;
    rotation: number;
    width: number;
    depth: number;
    height: number;
    /** Lower vanity body height, in meters. Overall height is derived from this, the mirror gap, and mirror height. */
    vanityHeight?: number;
    basinWidth?: number;
    basinDepth?: number;
    mirrorWidth?: number;
    mirrorDepth?: number;
    mirrorHeight?: number;
    mirrorGap?: number;
    /** Glass enclosure shape; old shower_diamond placements migrate to diamond. */
    showerStyle?: "diamond" | "rectangular" | "curved";
    /** Cut of the exposed front corner of a diamond shower, in meters. */
    showerCornerCut?: number;
    /** Legacy center-line depth retained for migration compatibility. */
    cabinetDepth?: number;
    /** Closed cabinet boundary edges in local furniture coordinates. */
    cabinetSegments?: CabinetSegment[];
    /** Visual construction applied to the selected cabinet door/front edge. */
    cabinetStyle?: CabinetStyle;
    /** Legacy cabinet color; per-part overrides take precedence. */
    color?: string;
    cabinetFinishes?: CabinetFinishes;
    /** Number of visible doors/panels across each configured cabinet front. */
    cabinetDoorCount?: number;
    /** Height of the lower section for segmented cabinets. */
    cabinetSectionOneHeight?: number;
    /** Open vertical gap between the lower and upper segmented sections. */
    cabinetHollowHeight?: number;
    /** Independent depth of the upper section for segmented cabinets. */
    cabinetUpperDepth?: number;
    /** Distance in meters from the floor to the bottom of the furniture. */
    elevation?: number;
    modelId?: string;
    name?: string;
    cameraSettings?: {secondaryEntityId?:string;externalUrl?:string;ptzProvider?:"auto"|"none"|"frigate"|"onvif";ptzEntityId?:string};
    customModel?: unknown;
    verticalReference?: VerticalReference;
};
export type Floor = {
    id: string;
    name: string;
    level: number;
    height: number;
    walls: Wall[];
    rooms: Room[];
    openings: Opening[];
    devices: DevicePlacement[];
    furniture: FurniturePlacement[];
};
export type DashboardWidgetGroupItem = {
    entityId: string;
    label?: string;
    unit?: string;
    precision?: number;
};
export type DashboardWidgetPosition = {
    x: number;
    y: number;
};
export type DashboardMetricWidget = {
    id: string;
    type: "metric";
    title: string;
    entityId: string;
    unit?: string;
    precision?: number;
    color?: string;
    order: number;
    visible: boolean;
    position?: DashboardWidgetPosition;
};
export type DashboardGroupWidget = {
    id: string;
    type: "group";
    title: string;
    items: DashboardWidgetGroupItem[];
    color?: string;
    order: number;
    visible: boolean;
    position?: DashboardWidgetPosition;
};
export type DashboardWidget = DashboardMetricWidget | DashboardGroupWidget;
export type FloorplanProject = {
    surfaceFinishes?: Record<string, {material?: string; texture?: string; color?: string}>;
    id: string;
    name: string;
    version: number;
    unit: "m";
    createdAt: string;
    updatedAt: string;
    floors: Floor[];
    assets: Asset[];
    materials: Material[];
    dashboardWidgets: DashboardWidget[];
};
export type BlueprintImport = {
    name: string;
    dataUrl: string;
    opacity?: number;
    scaleMeters?: number;
    aspectRatio?: number;
    scalePercent?: number;
    worldX?: number;
    worldY?: number;
    worldWidth?: number;
    worldHeight?: number;
};
export type HaEntity = {
    entityId: string;
    domain: string;
    name: string;
    state: string;
    attributes: Record<string, unknown>;
    areaId?: string;
    deviceId?: string;
    lastChanged?: string;
    lastUpdated?: string;
};
export type HaArea = {
    id: string;
    name: string;
};
export type RoomBindingSuggestion = {
    floorId: string;
    roomId: string;
    roomName: string;
    areaId: string;
    areaName: string;
    entityIds: string[];
};
export type DeviceAction = {
    type: "turn_on";
    entityId: string;
} | {
    type: "turn_off";
    entityId: string;
} | {
    type: "toggle";
    entityId: string;
} | {
    type: "set_brightness";
    entityId: string;
    brightness: number;
} | {
    type: "set_color_temperature";
    entityId: string;
    colorTempKelvin: number;
} | {
    type: "set_rgb_color";
    entityId: string;
    rgbColor: [number, number, number];
} | {
    type: "set_cover_position";
    entityId: string;
    position: number;
} | {
    type: "stop_cover";
    entityId: string;
} | {
    type: "set_temperature";
    entityId: string;
    temperature: number;
} | {
    type: "set_hvac_mode";
    entityId: string;
    mode: string;
} | {
    type: "set_fan_percentage";
    entityId: string;
    percentage: number;
};
export declare const CURRENT_PROJECT_VERSION = 6;
export declare function normalizeOpening(value: unknown): Opening;
export declare function normalizeFurniture(value: unknown, floorId: string): FurniturePlacement;
/** Upgrades persisted project JSON without discarding supported user-authored fields. */
export declare function normalizeFloorplanProject(value: unknown): FloorplanProject;
export declare function validateFloorplanProject(value: unknown): {
    valid: boolean;
    project?: FloorplanProject;
    issues: string[];
};
export { deriveRoomsFromWalls } from "./topology.js";
export declare const sampleAreas: HaArea[];
export declare const sampleEntities: HaEntity[];
export declare const sampleProject: FloorplanProject;
//# sourceMappingURL=index.d.ts.map
