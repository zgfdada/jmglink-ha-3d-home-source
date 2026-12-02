const MiB = 1024 * 1024;

export function registerDiscussionProxy(app,store) {
  const prefix='/api/resource-center/discussions';
  for(const [method,suffix] of [['GET',''],['GET','/profile'],['POST','/profile'],['POST',''],['GET','/:id'],['POST','/:id/replies'],['GET','/attachments/:id']]){
    const attachment=suffix==='/attachments/:id';
    const posting=method==='POST' && suffix!=='/profile';
    app.route({method,url:prefix+suffix,...(posting?{bodyLimit:28*MiB}:{}),handler:async (req,reply)=>{
      await store.ensureDefaultUser();
      const id=req.params?.id;
      if(id && !/^[a-f0-9-]{36}$/.test(id))throw Object.assign(Error(attachment?'附件编号无效':'话题编号无效'),{statusCode:400});
      const params=new URLSearchParams();
      if(method==='GET' && !attachment && req.query?.offset)params.set('offset',req.query.offset);
      if(method==='GET' && !attachment && id && req.query?.filter)params.set('filter',req.query.filter);
      if(method==='GET' && suffix==='' && req.query?.state!==undefined){
        const state=req.query.state;
        if(!['active','pending','archived'].includes(state))throw Object.assign(Error('无效的话题状态'),{statusCode:400});
        params.set('state',state);
        if(state==='archived')params.set('archived','1');
      }
      const query=params.size?'?'+params:'';
      if(attachment)reply.header('Cache-Control','private, no-store');
      return store.request('/v1/discussions'+suffix.replace(':id',id||'')+query,{method,body:method==='POST'?req.body:undefined,...(attachment?{limit:14*MiB}:{})});
    }});
  }
}
