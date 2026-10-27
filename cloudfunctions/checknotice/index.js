// Legacy system.glids management and direct users.ban writes are retired.
// The supported review, restriction and notification flows live in adminAction.
exports.main = async () => ({
  success: false,
  code: 'FEATURE_NOT_AVAILABLE',
  errCode: 'FEATURE_NOT_AVAILABLE'
})
