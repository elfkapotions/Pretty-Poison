import { context, downloadsHandler } from '../../../lib/handlers.js';
export default (req, res) => downloadsHandler(req, res, context(), req.query.id);
