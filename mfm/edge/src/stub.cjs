// Stand-in for Node-only or unused packages in the Worker bundle: @nestjs/swagger (API docs are
// off on the edge), socket.io (the unused MessagingModule) and dotenv (Wrangler supplies the
// environment). Each name Core imports is listed explicitly, because the bundler copies a CJS
// module's own properties into named imports. Decorators are no-ops; nothing here runs on a
// request path MFM serves.
const decoratorFactory = () => () => undefined;
class Unavailable {
  constructor() {
    throw new Error("This package is not available in the Worker build.");
  }
}

module.exports = {
  // @nestjs/swagger
  ApiTags: decoratorFactory,
  ApiBearerAuth: decoratorFactory,
  DocumentBuilder: Unavailable,
  SwaggerModule: Unavailable,
  // socket.io
  Server: Unavailable,
  // dotenv
  config: () => ({ parsed: {} }),
};
