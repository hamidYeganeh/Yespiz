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
  // A socket may close after fetch resolves but before the full receipt arrives.
  // Retry once with the same key. Never replay a rejected or unkeyed write.
  const receive=async (): Promise<T>=>{
    const response=await send();
    if(!response.ok){
      if(response.status>=500&&path!=="account/journey"&&typeof window!=="undefined")window.dispatchEvent(new CustomEvent("yespiz:experience",{detail:"request-error"}));
      const detail=await response.json().catch(()=>null);
      throw new ApiFailure(response.status,typeof detail?.message==="string"?detail.message:undefined);
    }
    if(method!=="GET"){
      const event=path==="orders"?"order":path==="account/satisfaction"?"feedback":path.endsWith("/review")?"review":path.endsWith("/cancel")?"cancel":path.endsWith("/payments")?"pay":null;
      if(event&&typeof window!=="undefined")window.dispatchEvent(new CustomEvent("yespiz:experience",{detail:event}));
    }
    return response.json();
  };
  try{
    return await receive();
  }catch(error){
    if(error instanceof ApiFailure || (!key && method!=="GET"))throw error;
    return receive();
  }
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
