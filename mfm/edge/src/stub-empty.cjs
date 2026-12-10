// Nest loads its optional add-ons (websockets socket module, microservices, class-validator…)
// with optionalRequire(); an empty module makes Nest treat them as "not installed", exactly as
// on a Node server without those packages.
module.exports = {};
