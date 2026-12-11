// Selecting PostgreSQL is explicit. DATABASE_URL alone was previously used
// for offline migration; it must not silently switch an existing site.
export function databaseMode(env=process.env){
 const mode=env.LL_DATABASE||'sqlite';
 if(!['sqlite','postgres'].includes(mode))throw Error('LL_DATABASE deve ser sqlite ou postgres.');
 if(mode==='postgres'&&!env.DATABASE_URL)throw Error('Defina DATABASE_URL para o PostgreSQL.');
 return mode;
}
export const postgresKeyPath=(env=process.env)=>env.LL_INSTALL_KEY_PATH||'data/postgres.install-key';
