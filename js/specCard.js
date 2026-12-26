import { quote, specs } from './config.js?v=2.3';

export function inquiryText(s, special) {
  const { rows, total } = quote(s);
  const lines = list => list.map(([a,b]) => a + '　' + b).join('\n');
  return ['良和展示櫃｜客製詢價單', lines(specs(s)), '特殊需求\n' + (special.trim() || '無'),
    '報價明細\n' + lines(rows) + '\n預估總計　' + total, '實際價格以正式報價為準。'].join('\n\n');
}

export async function downloadCard(s, stage) {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = '29px "Noto Sans TC","Microsoft JhengHei",sans-serif';
  ctx.font = font;
  const { rows,total } = quote(s);
  function wrap(list) {
    return list.map(([key,value]) => {
      const lines = [''];
      for (const char of value) {
        if (char==='\n' || ctx.measureText(lines.at(-1)+char).width>700) lines.push('');
        if (char!=='\n') lines[lines.length-1] += char;
      }
      return [key,lines];
    });
  }
  const table = wrap(specs(s)), prices = wrap(rows);
  const view = stage.capture();
  const width = 1200;
  const imageH = Math.min(1200, Math.round(1080*view.height/view.width));
  const imageW = Math.min(1080, imageH*view.width/view.height);
  const tableHeight = [...table,...prices].reduce((h,[,lines])=>h+24+lines.length*44,0);
  canvas.width = width;
  canvas.height = 474 + imageH + tableHeight;
  ctx.fillStyle = '#f7f6f2';
  ctx.fillRect(0,0,width,canvas.height);
  ctx.fillStyle = '#1b1b19';
  ctx.font = 'bold 48px "Noto Serif TC",serif';
  ctx.fillText('良和展示櫃',60,95);
  ctx.font = font;
  ctx.textAlign = 'right';
  ctx.fillText('訂製規格單',1140,92);
  ctx.drawImage(view,(width-imageW)/2,142,imageW,imageH);
  let y = 192 + imageH;
  function drawRows(list) {
    ctx.font = font;
    for (const [key,lines] of list) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#6e6559';
      ctx.fillText(key,60,y+31);
      ctx.fillStyle = '#1b1b19';
      ctx.textAlign = 'right';
      for (const text of lines) {
        ctx.fillText(text,1140,y+31);
        y+=44;
      }
      ctx.fillStyle = '#dedbd2';
      ctx.fillRect(60,y+8,1080,2);
      y+=24;
    }
  }
  drawRows(table);
  ctx.textAlign='left';
  ctx.fillStyle='#8a6a46';
  ctx.font='bold 34px "Noto Serif TC",serif';
  ctx.fillText('報價明細',60,y+50);
  y+=86;
  drawRows(prices);
  ctx.fillStyle='#1b1b19';
  ctx.fillRect(60,y+10,1080,92);
  ctx.fillStyle='white';
  ctx.fillText('預估總計',1110,y+68);
  ctx.textAlign='left';
  ctx.fillText(total,90,y+68);
  ctx.fillStyle='#6e6559';
  ctx.font='25px "Noto Sans TC",sans-serif';
  ctx.fillText('3D 示意圖僅供參考，顏色以實體色卡為準，實際金額以正式報價為準。',60,y+160);
  const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if (!blob) throw new Error('PNG');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = '良和展示櫃_' + s.width + 'x' + s.height + '.png';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
