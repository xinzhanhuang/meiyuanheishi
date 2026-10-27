// Legacy jubaoplus management endpoint is retired.
// The supported moderation, audit and review flows live in adminAction.
exports.main = async () => ({
  success: false,
  code: 'FEATURE_NOT_AVAILABLE',
  errCode: 'FEATURE_NOT_AVAILABLE'
})
