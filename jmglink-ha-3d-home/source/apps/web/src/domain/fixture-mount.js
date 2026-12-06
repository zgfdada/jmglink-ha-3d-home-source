const tops={'light.downlight':.013,'light.ceiling_panel':.024,'light.ceiling_round':.033,'light.ceiling':.046};
// The saved fixture position is the ceiling mounting plane.
export function ceilingFixtureOffset(modelId){return tops[modelId] ? -tops[modelId] : 0;}

// Local centres of the actual diffuser faces in BuiltinFixtureBody. The light
// shares the body's parent transform, including mounting offset and user scale.
const emitters={'light.downlight':[0,-.017,0],'light.ceiling_panel':[0,-.024,0],'light.ceiling_round':[0,-.03,0],'light.ceiling':[0,-.038,0],'light.chandelier':[0,-.542,0],'light.wall_sconce':[0,-.02,.087],'light.floor_lamp':[0,1.03,0]};
export function fixtureEmitterPosition(modelId,variant='ceiling'){
 const aliases={wall:'light.wall_sconce',floor:'light.floor_lamp'};
 return [...(emitters[modelId]??emitters[aliases[variant]??'light.'+variant]??emitters['light.ceiling'])];
}
