import {z} from 'zod'
import {actor,origin,rate,failure} from '@/lib/auth'
import {check} from '@/lib/db'
import {checkApproved} from '@/lib/commerce'
import {getPrivateFileUrl,uploadPrivateFile} from '@/lib/storage'

export async function POST(req:Request){try{
 origin(req);const u=await actor();checkApproved(u);await rate(u.id+'upload',12)
 check(Number(req.headers.get('content-length')||0)<=4500000,'Image must be smaller than 4 MB.')
 const data=await req.formData(),file=data.get('file'),kind=z.enum(['qr','proof','gallery']).parse(data.get('kind'))
 check(file instanceof File&&file.size>0&&file.size<=4000000,'Choose an image under 4 MB.')
 const b=Buffer.from(await file.arrayBuffer())
 const png=b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),jpg=b[0]===255&&b[1]===216&&b[2]===255,webp=b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'
 check(png||jpg||webp,'Choose a PNG, JPEG, or WebP image.')
 const ext=png?'png':jpg?'jpeg':'webp',path=u.id+'/'+kind+'/'+crypto.randomUUID()+'.'+ext
 await uploadPrivateFile(path,b,'image/'+ext)
 const url=await getPrivateFileUrl(path,3600)
 return Response.json({path,url})
}catch(e){return failure(e)}}
