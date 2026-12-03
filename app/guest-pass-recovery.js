// A remembered key grants access to one pass. Keep this allowlist free of booking/meet-up details.
const prefix='rustnuts.guest-pass.v1.';
const uuid=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const fields=['expiresAt','reference','rideId','token','version'];
export function recoveryRecord(value) {
  if(!value || Object.keys(value).sort().join()!==fields.join() || value.version!==1 ||
    !uuid.test(value.rideId) || !uuid.test(value.reference) || !/^[a-f0-9]{64}$/.test(value.token) ||
    typeof value.expiresAt!=='string' || !Number.isFinite(Date.parse(value.expiresAt))) throw Error('Invalid remembered pass.');
  return {version:1,rideId:value.rideId,reference:value.reference,expiresAt:value.expiresAt,token:value.token};
}

// Storage may be denied, unavailable or full. Never turn a failed write into a remembered-state claim.
export function createRecoveryStore(storage=()=>globalThis.localStorage) {
  function remove(target,key){target.removeItem(key);if(target.getItem(key)!==null)throw Error();}
  return {
    changed(event,ride) {
      try{return event.storageArea===storage() && (event.key===null || (event.key===prefix+ride && event.oldValue!==event.newValue));}
      catch{return false;}
    },
    list() {
      const records=[],expired=[];
      try {
        const target=storage();
        const keys=Array.from({length:target.length},(_,i)=>target.key(i)).filter(key=>key?.startsWith(prefix));
        for(const key of keys) {
          let value;
          try {value=recoveryRecord(JSON.parse(target.getItem(key)));if(key!==prefix+value.rideId)throw Error();}
          catch {remove(target,key);continue;}
          if(Date.parse(value.expiresAt)<=Date.now()){expired.push(value.rideId);remove(target,key);}
          else records.push(value);
        }
        return {records,expired,unavailable:false};
      } catch {return {records,expired,unavailable:true};}
    },
    save(value) {
      try {
        const record=recoveryRecord(value);
        if(Date.parse(record.expiresAt)<=Date.now())return false;
        const target=storage(),key=prefix+record.rideId,json=JSON.stringify(record);
        target.setItem(key,json);return target.getItem(key)===json;
      } catch {return false;}
    },
    forget(ride) {
      if(!uuid.test(ride))return false;
      try {remove(storage(),prefix+ride);return true;}catch{return false;}
    }
  };
}
