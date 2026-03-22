
function getJwtSecret() {
  return process.env.JWT_SECRET;
}

export { getJwtSecret };
