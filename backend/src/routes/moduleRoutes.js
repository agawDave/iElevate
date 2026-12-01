const express = require('express');
const { requireAuth, actAsSpecialist } = require('../middleware/authMiddleware');
const {
  uploadModuleResources,
  handleUploadErrors,
  MAX_FILES_PER_UPLOAD,
} = require('../middleware/moduleResourceUpload');
const {
  createModuleResourceToken,
  streamModuleResource,
  addMaterialFiles,
  addMaterialLink,
  deleteMaterial,
} = require('../controllers/moduleResourceController');
const { completeLearner, replaceCertificate, reopenLearner } = require('../controllers/learnerProgressController');
const { uploadCertificate } = require('../middleware/certificateUpload');
const { listModules } = require('../controllers/moduleController');

const router = express.Router();

// The admin can see and change a specialist's materials for them (X-Act-As-Specialist).
router.get('/', requireAuth, actAsSpecialist, listModules);
router.get('/:moduleId/resources/:resourceId/token', requireAuth, actAsSpecialist, createModuleResourceToken);
router.get('/:moduleId/resources/:resourceId/file', streamModuleResource);
router.post(
  '/:moduleId/resources/files',
  requireAuth,
  actAsSpecialist,
  handleUploadErrors(uploadModuleResources.array('files', MAX_FILES_PER_UPLOAD)),
  addMaterialFiles
);
router.post('/:moduleId/resources/links', requireAuth, actAsSpecialist, addMaterialLink);
router.delete('/:moduleId/resources/:resourceId', requireAuth, actAsSpecialist, deleteMaterial);
router.post('/:moduleId/learners/:beneficiaryId/complete', requireAuth, uploadCertificate, completeLearner);
router.put('/:moduleId/learners/:beneficiaryId/certificate', requireAuth, uploadCertificate, replaceCertificate);
router.delete('/:moduleId/learners/:beneficiaryId/complete', requireAuth, reopenLearner);

module.exports = router;
