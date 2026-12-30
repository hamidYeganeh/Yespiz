from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics as pm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor as H
from pypdf import PdfReader
for k,f in [('r','segoeui'),('b','segoeuib'),('s','seguisb'),('m','consola')]:
 pm.registerFont(TTFont(k,'C:/Windows/Fonts/'+f+'.ttf'))
p='output/pdf/Yespiz-Credentials-Checklist.pdf'
c=Canvas(p,pagesize=(596,842));c.setTitle('Yespiz | Account owner credential checklist');c.setAuthor('Yespiz')
ink='#162C31';mut='#496267';teal='#00695F';red='#BC3D24'
def txt(x,y,t,k='r',n=10,col=ink):
 c.setFont(k,n);c.setFillColor(H(col));c.drawString(x,842-y,t)
 return pm.stringWidth(t,k,n)
def rect(x,y,w,h,col,rad=0):
 c.setFillColor(H(col));c.roundRect(x,842-y-h,w,h,rad,fill=1,stroke=0)
def line(y):rect(38,y,520,.65,'#D6E0DE')
links=[]
def link(y,label,url):
 x=403;w=txt(x,y,label,'s',10,teal);assert w<154
 rect(x,y+2,w,.6,teal); c.linkURL(url,(x-3,842-y-5,x+w+4,842-y+11),relative=0,thickness=0);links.append(url)
def head(y,i,name,use):
 txt(38,y,i,'b',11,red);w=txt(64,y,name,'b',15);txt(75+w,y,use,'r',10,mut)
def item(y,label,key):
 txt(64,y,label,'r',10);w=txt(202,y,key,'m',9.5,mut);assert w<195
rect(0,0,596,6,'#E35031');txt(38,46,'Yespiz','b',21,red);txt(412,44,'VIENNA    /    ACCOUNT OWNER','b',9,mut)
txt(38,96,'Keys and account IDs','b',29)
txt(38,121,'Use the company accounts below. Each underlined link opens the relevant provider console.','r',11,mut)
rect(38,143,520,27,'#E9F2EF',5)
for x,t in [(64,'CREDENTIAL'),(202,'PROJECT FIELD'),(403,'WHERE TO FIND IT')]:txt(x,161,t,'b',8.5,teal)
head(198,'01','Stripe','Payments  /  Use the same sandbox for both keys')
item(224,'Publishable key','NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY');link(224,'Stripe API keys','https://dashboard.stripe.com/test/apikeys')
item(245,'Secret key','STRIPE_SECRET_KEY');link(245,'Stripe API keys','https://dashboard.stripe.com/test/apikeys')
item(266,'Signing secret','STRIPE_WEBHOOK_SECRET');link(266,'Stripe Webhooks','https://dashboard.stripe.com/test/webhooks')
txt(64,288,'The signing secret is available later, once the webhook endpoint has been registered.','r',9.8,mut)
line(307)
head(335,'02','Twilio','SMS verification for couriers')
item(362,'Account SID','TWILIO_ACCOUNT_SID');link(362,'Account dashboard','https://console.twilio.com/')
item(383,'API key SID','TWILIO_API_KEY_SID');link(383,'API keys & tokens','https://console.twilio.com/us1/account/keys-credentials/api-keys')
item(404,'API key secret','TWILIO_API_KEY_SECRET');link(404,'Create an API key','https://console.twilio.com/us1/account/keys-credentials/api-keys')
item(425,'Messaging Service SID','TWILIO_MESSAGING_SERVICE_SID');link(425,'Messaging Services','https://console.twilio.com/us1/develop/sms/services')
txt(64,448,'Save the secret when creating the key. If using a direct SMS sender instead of a Messaging','r',9.8,mut)
txt(64,462,'Service, use its phone number for TWILIO_FROM and skip the Messaging Service SID.','r',9.8,mut)
line(481)
head(509,'03','Google','Sign in with Google')
item(536,'Web client ID','GOOGLE_CLIENT_ID');link(536,'Google Auth clients','https://console.cloud.google.com/auth/clients')
txt(64,558,'Select the Web application client. Only the client ID is needed.','r',9.8,mut)
line(577)
head(605,'04','Apple','Sign in with Apple')
item(632,'Services ID','APPLE_SERVICE_ID');link(632,'Apple Identifiers','https://developer.apple.com/account/resources/identifiers/list/serviceId')
txt(64,654,'Select Services IDs and copy the identifier for the web app. No private key is needed.','r',9.8,mut)
rect(38,687,520,88,ink,9)
txt(55,713,'Keep credentials out of GitHub','b',12,'#FFFFFF')
txt(55,736,'No keys are needed to upload the code. Store secrets in the company password manager.','r',10,'#E5F4F2')
txt(55,752,'Please confirm when ready without sending passwords or keys by email or chat.','r',10,'#E5F4F2')
txt(38,808,'YESPIZ    /    VIENNA','b',8.5,mut);txt(489,808,'CHECKLIST   1 / 1','s',8.5,mut)
c.save()
a=PdfReader(p).pages[0];assert [o.get_object()['/A']['/URI'] for o in a['/Annots']]==links
print(len(links),'links verified')
