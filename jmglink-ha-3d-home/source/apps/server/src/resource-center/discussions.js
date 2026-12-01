export function registerDiscussionProxy(app,store) {
  const prefix='/api/resource-center/discussions';
  for(const [method,suffix] of [['GET',''],['GET','/profile'],['POST','/profile'],['POST',''],['GET','/:id'],['POST','/:id/replies']]){
    app.route({method,url:prefix+suffix,handler:async req=>{
      await store.ensureDefaultUser();
      const id=req.params?.id;
      if(id && !/^[a-f0-9-]{36}$/.test(id))throw Object.assign(Error('话题编号无效'),{statusCode:400});
      const params=new URLSearchParams();
      if(method==='GET' && req.query?.offset)params.set('offset',req.query.offset);
      if(method==='GET' && id && req.query?.filter)params.set('filter',req.query.filter);
      const query=params.size?'?'+params:'';
      return store.request('/v1/discussions'+suffix.replace(':id',id||'')+query,{method,body:method==='POST'?req.body:undefined});
    }});
  }
}
