import type { NextConfig } from 'next'
const config: NextConfig = {
  serverExternalPackages: ['pg','@electric-sql/pglite'],
  outputFileTracingExcludes: {'/*':['./.stockpulse*/**','./.stockpulse*','./.env*','./.git/**']},
  outputFileTracingIncludes: {'/*':['./supabase/migrations/*.sql','./supabase/migrations/*.fixture']},
  poweredByHeader: false,
  devIndicators: false,
  async headers(){return [{source:'/:path*',headers:[{key:'X-Content-Type-Options',value:'nosniff'},{key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},{key:'X-Frame-Options',value:'DENY'}]}]}
}
export default config
