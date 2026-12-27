export type Account = { name:string; email:string; phone?:string; birth:string; gender:string; photo:string };
export type Session = { account:Account; passwordPending:boolean; expiresAt:string };
export type Proof = { next:"sign-up"|"reset"|"set-password"; verificationToken:string };
export type Challenge = { challengeId:string; resendAt:string; expiresAt:string };

export const apiBase=process.env.NEXT_PUBLIC_YESPIZ_API_URL || (process.env.NODE_ENV==="development"?"http://localhost:7030/api/v1":"/api/v1");
export class ApiFailure extends Error {
  constructor(public status:number,public code?:string){super(String(status))}
}
export async function api<T>(path:string, data?:unknown, method=data===undefined?"GET":"POST",key?:string,language?:string): Promise<T> {
  const base=apiBase;
  const multipart=data instanceof FormData;
  const send=()=>fetch(base.replace(/\/$/,"")+"/"+path,{
    method,credentials:"include",cache:"no-store",signal:AbortSignal.timeout(15000),
    headers:{...(language?{"Accept-Language":language}:{}),...(key?{"Idempotency-Key":key}:{}),"X-Yespiz-Session":"cookie",...(data===undefined||multipart?{}:{"Content-Type":"application/json"})},
    body:multipart?data:data===undefined?undefined:JSON.stringify(data)
  });
  const response=await send().catch(error=>{
    if(!key)throw error;
    return send();
  });
  if(!response.ok){
    const detail=await response.json().catch(()=>null);
    throw new ApiFailure(response.status,typeof detail?.message==="string"?detail.message:undefined);
  }
  return response.json();
}

export function storeProfile(account:Account){
  localStorage.setItem("yespiz.profile.account",JSON.stringify(account));
  window.dispatchEvent(new Event("storage"));
}

export function acceptSession(session:Session){
  storeProfile(session.account);
  localStorage.setItem("yespiz.profile.password-pending",JSON.stringify(session.passwordPending?session.account.email:""));
  localStorage.setItem("yespiz.profile.password-reminder",JSON.stringify(session.passwordPending));
}

export function validContactPhone(phone:string){
  return /^\+[1-9]\d{6,14}$/.test(phone.replace(/[\s()-]/g,""));
}
