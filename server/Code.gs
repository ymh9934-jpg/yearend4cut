/**
 * 연말네컷 서버 (Google Apps Script)
 * 1) 탭 앱이 보낸 사진·촬영 영상을 내 드라이브 '연말네컷 사진' 폴더에 저장하고,
 *    링크가 있는 사람은 볼 수 있게 공유한 뒤 파일 id를 돌려줘요.
 * 2) 받기 페이지가 촬영 영상이 올라왔는지 물어보면 파일 id를 알려 줘요.
 * 3) 폰과 패드가 실시간으로 연결되지 않을 때, 폰이 찍은 사진을 잠깐 맡아 뒀다가
 *    패드가 가져가면 바로 지워요. ('연말네컷 임시' 폴더, 1시간 넘은 건 자동 정리)
 *
 * 보안: 처음 사진을 올린 탭의 비밀 열쇠를 기억해 두고, 그 열쇠가 없는 업로드는 거절해요.
 *       탭을 바꾸거나 앱을 지웠다 다시 깔았다면, 위쪽 메뉴에서 resetKey 를 골라 ▶실행 한 번 눌러 주세요.
 */

const FOLDER_NAME = '연말네컷 사진';
const RELAY_NAME = '연말네컷 임시';
const MAX_B64 = 14 * 1024 * 1024; // 파일 하나 최대 약 10MB

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (!body.data) return out_({ok: false, error: '파일이 비어 있어요'});
    if (String(body.data).length > MAX_B64) return out_({ok: false, error: '파일이 너무 커요'});
    if (!keyOk_(body.key)) return out_({ok: false, error: '이 탭의 열쇠가 등록된 열쇠와 달라요. Apps Script에서 resetKey를 실행해 주세요'});
    if (body.room) return relayPut_(body);
    const bytes = Utilities.base64Decode(body.data);
    const name = String(body.name || ('연말네컷_' + Date.now() + '.jpg')).slice(0, 120);
    const mime = /^(image\/jpeg|video\/mp4|video\/webm)$/.test(body.mime || '') ? body.mime : 'image/jpeg';
    const blob = Utilities.newBlob(bytes, mime, name);
    const file = folder_(FOLDER_NAME).createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return out_({ok: true, id: file.getId()});
  } catch (err) {
    return out_({ok: false, error: String(err && err.message || err)});
  }
}

function doGet(e) {
  try {
    if (e && e.parameter && e.parameter.room) return relayGet_(e.parameter.room);
    if (e && e.parameter && e.parameter.find) return find_(e.parameter.find);
    // 브라우저로 주소를 열어 보면 연결 확인용 메시지가 나와요.
    return out_({ok: true, app: '연말네컷', folder: FOLDER_NAME});
  } catch (err) {
    return out_({ok: false, error: String(err && err.message || err)});
  }
}

// 폰 → 임시 보관
function relayPut_(b) {
  const room = String(b.room).replace(/[^\w-]/g, '').slice(0, 40), n = parseInt(b.n, 10);
  if (!room || !(n >= 0 && n < 20)) return out_({ok: false, error: '잘못된 요청이에요'});
  const name = room + '__' + n + '.jpg', folder = folder_(RELAY_NAME);
  const old = folder.getFilesByName(name); while (old.hasNext()) old.next().setTrashed(true);
  folder.createFile(Utilities.newBlob(Utilities.base64Decode(b.data), 'image/jpeg', name));
  return out_({ok: true});
}

// 패드 ← 임시 보관 (가져가면 바로 지워요)
function relayGet_(roomRaw) {
  const room = String(roomRaw).replace(/[^\w-]/g, '').slice(0, 40), folder = folder_(RELAY_NAME);
  const shots = [], files = folder.getFiles(), old = Date.now() - 60 * 60 * 1000;
  while (files.hasNext()) {
    const f = files.next(), name = f.getName();
    if (name.indexOf(room + '__') === 0) {
      shots.push({n: parseInt(name.slice(room.length + 2), 10), data: Utilities.base64Encode(f.getBlob().getBytes())});
      f.setTrashed(true);
    } else if (f.getDateCreated().getTime() < old) f.setTrashed(true);
  }
  return out_({ok: true, shots: shots});
}

// 받기 페이지가 촬영 영상이 올라왔는지 물어봐요
function find_(tokRaw) {
  const tok = String(tokRaw).replace(/[^\w]/g, '').slice(0, 30);
  if (tok.length < 8) return out_({ok: false});
  const it = folder_(FOLDER_NAME).searchFiles("title contains '" + tok + "'");
  return it.hasNext() ? out_({ok: true, id: it.next().getId()}) : out_({ok: false});
}

// 처음 온 열쇠를 기억해요 (그다음부터는 같은 열쇠만 통과)
function keyOk_(key) {
  key = String(key || '');
  if (!/^[a-z0-9]{24}$/.test(key)) return false;
  const lock = LockService.getScriptLock(); lock.waitLock(5000);
  try {
    const props = PropertiesService.getScriptProperties(), saved = props.getProperty('KEY');
    if (!saved) { props.setProperty('KEY', key); return true; }
    return saved === key;
  } finally { lock.releaseLock(); }
}

// 탭을 바꿨을 때 한 번 실행하면, 다음에 처음 사진을 올리는 탭의 열쇠로 다시 등록돼요
function resetKey() {
  PropertiesService.getScriptProperties().deleteProperty('KEY');
}

function folder_(name) {
  const it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
