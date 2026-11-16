// Se carga antes de cada archivo de prueba (`npm test`). `.env.docker` solo trae
// la base local, y sin JWT_SECRET el módulo de auth se niega a cargar: media
// suite caía por eso y no por lo que probaba. Un secreto puesto en el entorno
// manda; este solo cubre su ausencia y nunca sale de las pruebas.
process.env.JWT_SECRET ||= 'secreto-local-solo-para-pruebas-0123456789'
