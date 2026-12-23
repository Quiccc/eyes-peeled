// Invite page (add.html). A separate file so the page's Content-Security-Policy can forbid inline scripts.
// Set to "https://apps.apple.com/app/id6836483877" once the iOS app is public: the link is dead before that.
var APP_STORE_URL = '';
var raw = location.pathname.replace(/^\/add\/?/, '').split('/')[0] || '';
var name = '';
try {
  name = decodeURIComponent(raw);
} catch (e) {
  name = raw; // a malformed link still shows the page
}
name = name.toLowerCase().replace(/[^a-z0-9_]/g, '');
if (name) {
  document.getElementById('title').textContent = '@' + name + ' invited you to Eyes Peeled';
  document.getElementById('open').href = 'eyespeeled://add/' + name;
}
if (APP_STORE_URL) {
  var ios = document.getElementById('ios');
  ios.href = APP_STORE_URL;
  ios.hidden = false;
}
