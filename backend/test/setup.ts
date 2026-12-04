// Se carga antes de cada archivo de prueba (`npm test`). `.env.docker` solo trae
// la base local, y sin JWT_SECRET el módulo de auth se niega a cargar: media
// suite caía por eso y no por lo que probaba. Un secreto puesto en el entorno
// manda; este solo cubre su ausencia y nunca sale de las pruebas.
process.env.JWT_SECRET ||= 'secreto-local-solo-para-pruebas-0123456789'

// Los comercios de prueba abren de 00:00 a 23:59:59.999999 con 1 min de
// preparación (el mínimo que acepta la base): su corte queda a las 23:59 de
// Lima. Una prueba que arrancaba en el último minuto del día veía el local
// "pasado el corte" y fallaba sin que nada estuviera roto, y con el CI en rojo
// Railway se saltaba el despliegue (2026-12-04). Si faltan 3 min o menos para la
// medianoche de Lima, se espera a que pase. Espera síncrona: este archivo se
// carga como CommonJS y no admite await en el nivel superior.
{
  const [h, m, s] = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(new Date()).split(':').map(Number)
  const faltan = 24 * 3600 - (h * 3600 + m * 60 + s)
  if (faltan <= 180) {
    console.log(`[pruebas] faltan ${faltan} s para la medianoche de Lima: se espera a que pase`)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, (faltan + 5) * 1000)
  }
}
