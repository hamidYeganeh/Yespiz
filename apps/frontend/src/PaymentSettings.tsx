import {useEffect,useState} from 'react'
import {api} from './panel-api'
const labels={card:'Card via Stripe',klarna:'Klarna',googlePay:'Google Pay',applePay:'Apple Pay'}
type Key=keyof typeof labels
type Settings={version:number;methods:Record<Key,boolean>}
const path='admin/resources/payment-methods'
export default function PaymentSettings({token}:{token:string}){
 const [data,set]=useState<Settings>()
 const [busy,wait]=useState(false)
 const [status,show]=useState('')
 const [attempt,retry]=useState(0)
 useEffect(()=>{
   let active=true
   api<Settings>(path,token).then(r=>{if(active){set(r);show('')}}).catch(()=>{if(active)show('Could not load payment settings.')})
   return ()=>{active=false}
 },[token,attempt])
 return <article>
   <h2>Payment methods</h2>
   <p>These settings apply to all cities. Turning off all methods pauses checkout. Wallet availability also depends on the device and Stripe account.</p>
   {data&&<form key={data.version} onSubmit={async e=>{
     e.preventDefault()
     const fields=new FormData(e.currentTarget)
     const methods=Object.fromEntries(Object.keys(labels).map(k=>[k,fields.has(k)]))
     if(!Object.values(methods).some(Boolean)&&!window.confirm('Pause checkout in all cities?'))return
     wait(true);show('')
     try{set(await api<Settings>(path,token,{expectedVersion:data.version,methods},'PUT'));show('Payment settings saved.')}
     catch{set(undefined);show('Could not confirm changes. Reload current settings.')}
     finally{wait(false)}
   }}>
     <fieldset disabled={busy}>
       {(Object.keys(labels) as Key[]).map(k=><label key={k}><input type="checkbox" name={k} defaultChecked={data.methods[k]}/>{labels[k]}</label>)}
       <button>Save payment methods</button>
     </fieldset>
   </form>}
   <p role="status">{status}</p>
   {!data&&status&&<button onClick={()=>retry(i=>i+1)}>Reload</button>}
 </article>
}
