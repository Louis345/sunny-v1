import Anthropic from '@anthropic-ai/sdk';
import {expect,it,vi} from 'vitest';
import {requestPlannerMessage,readPlannerToolReceipt,plannerTransportPolicy} from './plannerTransport';
const params={model:'claude-opus-5-5',max_tokens:6000,messages:[{role:'user' as const,content:'fixture'}],tools:[{name:'submit',input_schema:{type:'object' as const}}],tool_choice:{type:'tool' as const,name:'submit'}};
it.each(['claude-opus-5-6','claude-opus-5-5','claude-sonnet-5-5','claude-fable-5-1'])('streams %s with an explicit reasoning budget and no automatic retry',async(model)=>{
 const message={stop_reason:'tool_use',content:[{type:'tool_use',name:'submit',input:{ok:true}}]};
 const finalMessage=vi.fn(async()=>message),stream=vi.fn((_args:unknown,_options?:unknown)=>({finalMessage})),create=vi.fn();
 expect(await requestPlannerMessage({messages:{stream,create}} as never,{...params,model})).toBe(message);
 expect(create).not.toHaveBeenCalled();expect(stream).toHaveBeenCalledTimes(1);expect(finalMessage).toHaveBeenCalledTimes(1);
 expect(stream.mock.calls[0]).toMatchObject([{model,max_tokens:32000,output_config:{effort:'high'},tool_choice:{type:'auto'}},{timeout:300000,maxRetries:0}]);
});
it('preserves legacy model request settings',async()=>{
 const create=vi.fn(async()=>({content:[]})),stream=vi.fn();
 await requestPlannerMessage({messages:{create,stream}} as never,{...params,model:'claude-sonnet-4-5'},{timeout:120000});
 expect(stream).not.toHaveBeenCalled();expect(create.mock.calls[0]).toMatchObject([{max_tokens:6000,tool_choice:params.tool_choice},{timeout:120000,maxRetries:0}]);
});
it.each(['max_tokens','refusal','model_context_window_exceeded'])('names known %s results before reading even a plausible tool',reason=>{
 expect(()=>readPlannerToolReceipt({plannerMessage:{stop_reason:reason,content:[{type:'tool_use',name:'submit',input:{ok:true}}]}},'submit')).toThrow('planner_response_'+reason);
});
it('supports preserved legacy proposals and thinking before the requested tool',()=>{
 expect(readPlannerToolReceipt({ok:true},'submit')).toEqual({ok:true});
 expect(readPlannerToolReceipt({plannerMessage:{stop_reason:'tool_use',content:[{type:'thinking',thinking:''},{type:'tool_use',name:'submit',input:{ok:true}}]}},'submit')).toEqual({ok:true});
});
it('decodes a list wrapped in its own field name inside JSON text',()=>{
 const schema={type:'object',properties:{priors:{type:'array',items:{type:'object'}}},required:['priors']};
 const raw={plannerMessage:{stop_reason:'tool_use',content:[{type:'tool_use',name:'submit',input:{priors:'{"priors":[{"confidence":0.3}]}'}}]}};
 expect(readPlannerToolReceipt(raw,'submit',schema)).toEqual({priors:[{confidence:0.3}]});
});
it('allows configured effort and budget, refuses invalid settings before a call',async()=>{
 const stream=vi.fn((_args:unknown,_options?:unknown)=>({finalMessage:async()=>({content:[]})}));
 try{
 vi.stubEnv('SUNNY_PLANNER_EFFORT','medium');vi.stubEnv('SUNNY_PLANNER_MAX_TOKENS','48000');
 await requestPlannerMessage({messages:{stream}} as never,params);
 expect(stream.mock.calls[0]?.[0]).toMatchObject({max_tokens:48000,output_config:{effort:'medium'}});
 vi.stubEnv('SUNNY_PLANNER_EFFORT','nonsense');
 await expect(requestPlannerMessage({messages:{stream}} as never,params)).rejects.toThrow('planner_effort_invalid');
 expect(stream).toHaveBeenCalledTimes(1);
 }finally{vi.unstubAllEnvs();}
});
it('does not retry a timed-out stream or turn its unknown outcome into a refusal',async()=>{
 const stream=vi.fn((_args:unknown,_options?:unknown)=>({finalMessage:async()=>{throw Error('timeout');}}));
 await expect(requestPlannerMessage({messages:{stream}} as never,params)).rejects.toThrow('timeout');expect(stream).toHaveBeenCalledTimes(1);
});

it.each(['max_tokens','refusal'])('receives %s through the real SDK SSE parser with no network',async(reason)=>{
 const events=[
  {type:'message_start',message:{id:'fixture',type:'message',role:'assistant',model:params.model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:1,output_tokens:0}}},
  {type:'message_delta',delta:{stop_reason:reason,stop_sequence:null},usage:{output_tokens:32000}},
  {type:'message_stop'},
 ];
 const fetch=vi.fn(async(_url:unknown,init?:RequestInit)=>{
  expect(JSON.parse(String(init?.body))).toMatchObject({stream:true,max_tokens:32000,output_config:{effort:'high'},tool_choice:{type:'auto'}});
  return new Response(events.map(e=>`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''),{headers:{'content-type':'text/event-stream'}});
 });
 const client=new Anthropic({apiKey:'synthetic-unused',fetch});
 const message=await requestPlannerMessage(client,params);
 expect(()=>readPlannerToolReceipt({plannerMessage:message},'submit')).toThrow('planner_response_'+reason);expect(fetch).toHaveBeenCalledTimes(1);
});

it('uses the same configured bounded deadline for the current Planner without changing its model or token budget',()=>{
 try{vi.stubEnv('SUNNY_PLANNER_TIMEOUT_MS','240000');
 expect(plannerTransportPolicy('claude-sonnet-5',16000,120000)).toMatchObject({streaming:true,timeout:240000,maxTokens:16000});
 }finally{vi.unstubAllEnvs();}
});

it('honors an explicit caller deadline for adaptive models too',()=>{
 expect(plannerTransportPolicy('claude-opus-5-5',6000,60000).timeout).toBe(60000);
});
it('logs how long a streamed Planner turn waits for its first event, apart from the total',async()=>{
 const log=vi.spyOn(console,'log').mockImplementation(()=>{});
 try{
  vi.useFakeTimers({now:0});
  let emit:(event:{type:string})=>void=()=>{};
  const finalMessage=async()=>{vi.setSystemTime(1500);emit({type:'message_start'});vi.setSystemTime(4000);return {id:'m1',stop_reason:'tool_use',content:[],usage:{input_tokens:1,output_tokens:2}};};
  const stream=vi.fn(()=>({on:(name:string,handler:(event:{type:string})=>void)=>{if(name==='streamEvent')emit=handler;},finalMessage}));
  await requestPlannerMessage({messages:{stream}} as never,{...params,model:'claude-sonnet-5'});
  const received=log.mock.calls.map(call=>String(call[0])).find(line=>line.includes('[received]'))!;
  expect(received).toContain('elapsed_ms=4000');
  expect(received).toContain('first_event_ms=1500');
 }finally{vi.useRealTimers();log.mockRestore();}
});

// BONUS-02: a long answer that is still streaming must not be cut by a fixed wall clock (the bonus tutor died at 300006 ms).
it('with a stall limit, keeps a stream that is still sending events past the old wall clock',async()=>{
 vi.useFakeTimers({now:0});
 const log=vi.spyOn(console,'log').mockImplementation(()=>{});
 // The real AbortSignal.timeout ignores fake timers; this one follows them, so a wall-clock cut would show.
 const timeout=vi.spyOn(AbortSignal,'timeout').mockImplementation((ms:number)=>{const c=new AbortController();setTimeout(()=>c.abort(Error('Request was aborted.')),ms);return c.signal;});
 try{
  let emit:(event:{type:string})=>void=()=>{};let signal:AbortSignal|undefined;
  const finalMessage=()=>new Promise((resolve,reject)=>{
   signal!.addEventListener('abort',()=>reject(signal!.reason ?? Error('aborted')));
   let ticks=0;
   const tick=()=>{ticks++;emit({type:'content_block_delta'});if(ticks<40)setTimeout(tick,10000);else resolve({id:'m1',stop_reason:'tool_use',content:[],usage:{input_tokens:1,output_tokens:2}});};
   setTimeout(tick,10000);
  });
  const stream=vi.fn((_args:unknown,options:{signal:AbortSignal})=>{signal=options.signal;return {on:(name:string,handler:(event:{type:string})=>void)=>{if(name==='streamEvent')emit=handler;},finalMessage};});
  const settled=requestPlannerMessage({messages:{stream}} as never,params,{stallTimeout:60000}).catch((error:unknown)=>error);
  await vi.advanceTimersByTimeAsync(400000);
  expect(await settled).toMatchObject({id:'m1'});
 }finally{vi.useRealTimers();log.mockRestore();timeout.mockRestore();}
});
it('with a stall limit, cuts a stream that goes silent and says why',async()=>{
 vi.useFakeTimers({now:0});
 const err=vi.spyOn(console,'error').mockImplementation(()=>{});const log=vi.spyOn(console,'log').mockImplementation(()=>{});
 try{
  let signal:AbortSignal|undefined;
  const finalMessage=()=>new Promise((_resolve,reject)=>{signal!.addEventListener('abort',()=>reject(signal!.reason));});
  const stream=vi.fn((_args:unknown,options:{signal:AbortSignal})=>{signal=options.signal;return {on:()=>{},finalMessage};});
  const caught=requestPlannerMessage({messages:{stream}} as never,params,{stallTimeout:60000}).catch((error:unknown)=>error);
  await vi.advanceTimersByTimeAsync(61000);
  expect(String(await caught)).toContain('planner_stream_stalled');
  expect(err.mock.calls.map(c=>String(c[0])).find(l=>l.includes('[failed]'))).toContain('events=0');
 }finally{vi.useRealTimers();err.mockRestore();log.mockRestore();}
});
it('asks for summarized thinking only when the caller opts in, so other callers are unchanged',async()=>{
 const log=vi.spyOn(console,'log').mockImplementation(()=>{});
 try{
  const finalMessage=async()=>({content:[]}),stream=vi.fn((_args:unknown,_options?:unknown)=>({finalMessage}));
  await requestPlannerMessage({messages:{stream}} as never,params,{thinkingDisplay:'summarized'});
  expect(stream.mock.calls[0]?.[0]).toMatchObject({thinking:{type:'adaptive',display:'summarized'},output_config:{effort:'high'}});
  await requestPlannerMessage({messages:{stream}} as never,params);
  expect(stream.mock.calls[1]?.[0]).not.toHaveProperty('thinking');
  await requestPlannerMessage({messages:{stream}} as never,{...params,model:'claude-sonnet-4-5'},{thinkingDisplay:'summarized'}).catch(()=>{});
 }finally{log.mockRestore();}
});

// 2026-12-23: a lesson's web search read whole pages, and the lesson's own cost counted only the question. The provider sends the
// full count in the last event; the pinned SDK copies only the output count from it, so the cost was too low.
it('counts what the provider counted at the end of the call, web pages read included',async()=>{
 let emit:(event:unknown)=>void=()=>{};
 const finalMessage=async()=>{emit({type:'message_start'});emit({type:'message_delta',usage:{input_tokens:41000,output_tokens:9,cache_read_input_tokens:null,server_tool_use:{web_search_requests:3}}});return {id:'m1',stop_reason:'end_turn',content:[],usage:{input_tokens:7,output_tokens:9,cache_read_input_tokens:5}};};
 const stream=vi.fn(()=>({on:(name:string,handler:(event:unknown)=>void)=>{if(name==='streamEvent')emit=handler;},finalMessage}));
 const message=await requestPlannerMessage({messages:{stream,create:vi.fn()}} as never,{model:'claude-opus-5-6',max_tokens:100,messages:[]});
 expect(message.usage).toMatchObject({input_tokens:41000,output_tokens:9,cache_read_input_tokens:5,server_tool_use:{web_search_requests:3}});
});
