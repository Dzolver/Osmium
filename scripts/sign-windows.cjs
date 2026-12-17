// Windows Authenticode signing hook for electron-builder (win.signtoolOptions.sign).
//
// Does NOTHING unless the environment variable WINDOWS_SIGN_COMMAND is set, so unsigned
// builds keep working. Once Soul Render Studios has a code-signing certificate, add the
// command for your signing provider as the GitHub Actions secret WINDOWS_SIGN_COMMAND, using
// {file} where the file path goes. Examples (see docs/CODE-SIGNING.md):
//   SSL.com eSigner:  CodeSignTool sign -username=... -password=... -totp_secret=... -input_file_path={file} -override
//   Certum SimplySign / hardware token (signtool):
//                     signtool sign /tr http://time.certum.pl /td sha256 /fd sha256 /a {file}
const { execSync } = require('node:child_process');

exports.default = async function sign(configuration) {
  const template = process.env.WINDOWS_SIGN_COMMAND;
  if (!template) return; // unsigned build
  const file = configuration.path;
  if (!file) return;
  console.log(`  • signing ${require('node:path').basename(file)} (Soul Render Studios)`);
  execSync(template.split('{file}').join(`"${file}"`), { stdio: 'inherit' });
};
