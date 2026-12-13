import { context, orderHandler } from '../../lib/handlers.js';
export default (req, res) => orderHandler(req, res, context(), req.query.id);
