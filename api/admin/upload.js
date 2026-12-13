import { context } from '../../lib/handlers.js';
import { adminUploadHandler } from '../../lib/admin-upload.js';
export default (req, res) => adminUploadHandler(req, res, context());
