export const PRESENCE_TTL = 65000;
const valid = new Set(['available','busy','offline']);
export function createPresence({clock=Date.now,ttl=PRESENCE_TTL,maxSessions=20000}={}){
  const sessions=new Map();
  const accounts=new Map();
  function remove(session){
    const entry=sessions.get(session);
    if(!entry)return;
    sessions.delete(session);
    const group=accounts.get(entry.account);
    group.delete(session);
    if(!group.size)accounts.delete(entry.account);
  }
  function sweep(now=clock()){
    for(const [session,entry] of sessions)if(entry.until<=now)remove(session);
  }
  function update(session,account,state,sessionExpires=Infinity){
    if(!valid.has(state))throw new TypeError('Invalid presence state');
    const now=clock();
    if(state==='offline'||sessionExpires<=now){remove(session);return true;}
    if(!sessions.has(session)&&sessions.size>=maxSessions){sweep(now);if(sessions.size>=maxSessions)return false;}
    if(sessions.get(session)?.account!==account)remove(session);
    const group=accounts.get(account)||new Set();
    group.add(session);accounts.set(account,group);
    sessions.set(session,{account,state,until:Math.min(now+ttl,sessionExpires)});
    return true;
  }
  function get(account){
    const now=clock();const group=accounts.get(account);
    if(!group)return 'offline';
    let state='offline';
    for(const session of group){
      const entry=sessions.get(session);
      if(entry.until<=now){remove(session);continue;}
      if(entry.state==='busy')state='busy';
      else if(state==='offline')state='available';
    }
    return state;
  }
  return {update,get,remove,sweep};
}
