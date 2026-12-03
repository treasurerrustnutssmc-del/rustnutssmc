// A remembered key grants access to one pass. Keep this allowlist free of booking/meet-up details.
const prefix=version=>'rustnuts.guest-pass.v'+version+'.';
const uuid=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const fields=['expiresAt','reference','rideId','token','version'];
export function recoveryRecord(value) {
  if(!value || Object.keys(value).sort().join()!==fields.join() || ![1,2].includes(value.version) ||
    !uuid.test(value.rideId) || !uuid.test(value.reference) || !/^[a-f0-9]{64}$/.test(value.token) ||
    typeof value.expiresAt!=='string' || !Number.isFinite(Date.parse(value.expiresAt))) throw Error('Invalid remembered pass.');
  return {version:value.version,rideId:value.rideId,reference:value.reference,expiresAt:value.expiresAt,token:value.token};
}

// Storage may be denied, unavailable or full. Never turn a failed write into a remembered-state claim.
export function createRecoveryStore(storage=()=>globalThis.localStorage) {
  function remove(target,key){target.removeItem(key);if(target.getItem(key)!==null)throw Error();}
  return {
    changed(event,ride,version=1) {
      try{return event.storageArea===storage() && (event.key===null || (event.key===prefix(version)+ride && event.oldValue!==event.newValue));}
      catch{return false;}
    },
    list() {
      const records=[],expired=[],expiredWaits=[],invalid=[];
      try {
        const target=storage();
        const keys=Array.from({length:target.length},(_,i)=>target.key(i)).filter(key=>key?.startsWith(prefix(1)) || key?.startsWith(prefix(2)));
        for(const key of keys) {
          let value;
          try {value=recoveryRecord(JSON.parse(target.getItem(key)));if(key!==prefix(value.version)+value.rideId)throw Error();}
          catch {
            const version=key.startsWith(prefix(2))?2:1,rideId=key.slice(prefix(version).length);
            if(uuid.test(rideId))invalid.push({rideId,version});
            remove(target,key);continue;
          }
          if(Date.parse(value.expiresAt)<=Date.now()){(value.version===2?expiredWaits:expired).push(value.rideId);remove(target,key);}
          else records.push(value);
        }
        return {records,expired,expiredWaits,invalid,unavailable:false};
      } catch {return {records,expired,expiredWaits,invalid,unavailable:true};}
    },
    save(value) {
      try {
        const record=recoveryRecord(value);
        if(Date.parse(record.expiresAt)<=Date.now())return false;
        const target=storage(),key=prefix(record.version)+record.rideId,json=JSON.stringify(record);
        const prior=target.getItem(key);
        if(prior!==null){
          const existing=recoveryRecord(JSON.parse(prior));
          if(Date.parse(existing.expiresAt)>Date.now() && (existing.token!==record.token || existing.reference!==record.reference))return false;
        }
        target.setItem(key,json);return target.getItem(key)===json;
      } catch {return false;}
    },
    forget(ride,version=1,reference) {
      if(!uuid.test(ride) || ![1,2].includes(version))return false;
      try {
        const target=storage(),key=prefix(version)+ride;
        const prior=target.getItem(key);
        if(prior!==null && reference && recoveryRecord(JSON.parse(prior)).reference!==reference)return false;
        remove(target,key);return true;
      }catch{return false;}
    }
  };
}
