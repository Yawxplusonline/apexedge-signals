'use strict';

const { handleApiRequest } = require('../lib/apiHandler');

module.exports = async (req, res) => {
  return handleApiRequest(req, res);
};
