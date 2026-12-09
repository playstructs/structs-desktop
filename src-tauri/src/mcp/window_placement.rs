//! Physical-pixel placement recovery for the Console. No window or disk side effects.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect { pub x: i32, pub y: i32, pub width: u32, pub height: u32 }

fn overlap(a: Rect, b: Rect) -> u64 {
    let width = (i64::from(a.x) + i64::from(a.width)).min(i64::from(b.x) + i64::from(b.width)) - i64::from(a.x).max(i64::from(b.x));
    let height = (i64::from(a.y) + i64::from(a.height)).min(i64::from(b.y) + i64::from(b.height)) - i64::from(a.y).max(i64::from(b.y));
    width.max(0) as u64 * height.max(0) as u64
}

/// First work area is the preferred fallback (normally the primary display).
/// Retain intentional partial overlap when enough title bar remains reachable.
pub fn recover(window: Rect, work_areas: &[Rect], title_height: u32) -> Option<Rect> {
    let title = Rect {height:title_height.min(window.height),..window};
    let areas:Vec<Rect> = work_areas.iter().copied().filter(|r|r.width>0&&r.height>0).collect();
    if areas.iter().any(|area| window.width<=area.width && window.height<=area.height
        && title.y>=area.y && i64::from(title.y)+i64::from(title.height)<=i64::from(area.y)+i64::from(area.height)
        && overlap(title,*area)>=u64::from(120.min(window.width))*u64::from(title.height)) { return None; }
    let mut target = *areas.first()?;
    for area in areas.iter().skip(1) { if overlap(window,*area)>overlap(window,target) {target=*area;} }
    let width=window.width.min(target.width);let height=window.height.min(target.height);
    Some(Rect{x:target.x.saturating_add(((target.width-width)/2) as i32),y:target.y.saturating_add(((target.height-height)/2) as i32),width,height})
}

#[cfg(test)]
mod tests {
 use super::*;
 const SCREEN:Rect=Rect{x:0,y:24,width:1440,height:876};
 #[test] fn leaves_a_reachable_window_alone(){assert_eq!(recover(Rect{x:-40,y:40,width:1000,height:700},&[SCREEN],30),None);}
 #[test] fn missing_display_uses_primary_work_area(){assert_eq!(recover(Rect{x:3000,y:100,width:1000,height:700},&[SCREEN],30),Some(Rect{x:220,y:112,width:1000,height:700}));}
 #[test] fn fits_large_windows_without_covering_system_reserved_space(){assert_eq!(recover(Rect{x:0,y:0,width:2000,height:1400},&[SCREEN],30),Some(SCREEN));}
 #[test] fn preserves_negative_coordinate_displays(){let left=Rect{x:-1920,y:0,width:1920,height:1080};assert_eq!(recover(Rect{x:-1800,y:80,width:1200,height:800},&[SCREEN,left],30),None);}
 #[test] fn recovers_a_title_bar_above_the_display(){assert!(recover(Rect{x:80,y:-200,width:1000,height:700},&[SCREEN],30).is_some());}
 #[test] fn no_display_information_does_not_move_windows(){assert_eq!(recover(SCREEN,&[],30),None);}
}
