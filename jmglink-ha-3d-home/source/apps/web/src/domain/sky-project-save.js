// Serialize sky-only patches against the latest project version, never a captured full snapshot.
export function createSkyProjectSaver(getProject, saveProject) {
  let queue=Promise.resolve();
  return (projectId,patch)=>{
    const next=queue.catch(()=>{}).then(async()=>{
      const current=getProject();
      if(current?.id!==projectId)throw Error('户型已切换，请在当前户型重新调整');
      return saveProject({...current,...patch});
    });
    queue=next;return next;
  };
}
