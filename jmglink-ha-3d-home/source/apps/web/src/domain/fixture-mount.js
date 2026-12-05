const tops={'light.downlight':.013,'light.ceiling_panel':.024,'light.ceiling_round':.033,'light.ceiling':.046};
// The saved fixture position is the ceiling mounting plane.
export function ceilingFixtureOffset(modelId){return tops[modelId] ? -tops[modelId] : 0;}
