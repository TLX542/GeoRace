import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors as C } from '../theme';
import { useAuthStore } from '../stores/authStore';
import { useFriendStore } from '../stores/friendStore';
import { useRunStore } from '../stores/runStore';
import { useCourseStore } from '../stores/courseStore';
import { formatDuration, paceFrom } from '../utils/time';
import { weekly, routes } from '../demo';

export const km = n => n.toFixed(1).replace('.', ',');
export const clock = seconds => formatDuration(seconds * 1000);

export function Action({ title, onPress, secondary, icon = 'arrow-forward' }) {
  const color = secondary ? C.accent : C.background;
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({pressed}) => [s.action, {backgroundColor: secondary ? C.selected : C.accent, opacity: pressed ? 0.75 : 1}]}>
      <Text style={{color,fontSize:16,fontWeight:'800',flexShrink:1}}>{title}</Text>
      <Ionicons name={icon} color={color} size={20}/>
    </Pressable>
  );
}

export function Entry({ title, detail, value, onPress, active }) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={[s.row,s.entry,active && {backgroundColor:C.selected}]}>
      <View style={{flex:1}}>
        <Text style={s.name}>{title}</Text>
        {!!detail && <Text style={s.detail}>{detail}</Text>}
      </View>
      {!!value && <Text style={s.number}>{value}</Text>}
      {!!onPress && <Ionicons name="chevron-forward" size={17} color={C.secondary}/>}
    </Pressable>
  );
}

export function Home({ navigation, name, runs, demo, challenge, courses = [], busy, onCourse, onDemo }) {
  const {days,total,streak} = weekly(runs);
  const latest = runs[0];
  const delta = latest?.raceResults?.totalDeltaMs;
  const rank = demo && (demo.elo < 1000 ? 'Bronze' : demo.elo < 1500 ? 'Argent' : demo.elo < 2000 ? 'Or' : 'Platine');
  const next = demo && Math.max(1000, (Math.floor(demo.elo/500)+1)*500);
  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.row}>
        <View style={{flex:1}}>
          <Text style={s.kicker}>{demo ? 'DÉMONSTRATION' : 'TABLEAU DE BORD'}</Text>
          <Text style={s.title} numberOfLines={1} adjustsFontSizeToFit>Salut {name} !</Text>
        </View>
        <Pressable accessibilityLabel="Voir mon profil" onPress={()=>navigation.navigate('Profil')} style={s.avatar}>
          <Text style={s.number}>{name?.slice(0,1).toUpperCase()}</Text>
        </Pressable>
      </View>
      <View style={s.card}>
        <View style={s.row}>
          <Text style={[s.kicker,{flex:1}]}>CETTE SEMAINE</Text>
          <Ionicons name="flame" size={16} color={C.warning}/>
          <Text style={s.detail}>{streak} jour{streak !== 1 ? 's' : ''} de suite</Text>
        </View>
        <View style={s.row}>
          <Text style={s.big}>{km(total)} <Text style={s.number}>km</Text></Text>
          <View style={s.chart}>
            {days.map((d,i)=>(
              <View key={i} style={{alignItems:'center',flex:1}} accessible accessibilityLabel={km(d)+' km'}>
                <View style={{height:Math.max(4,d/Math.max(1,...days)*45),width:'62%',borderRadius:5,backgroundColor:d ? C.accent : C.border}}/>
                <Text style={{color:C.secondary,fontSize:10,marginTop:5}}>{'LMMJVSD'[i]}</Text>
              </View>
            ))}
          </View>
        </View>
        {demo && <>
          <View style={s.row}>
            <Ionicons name="shield-half" size={18} color={C.text}/>
            <Text style={[s.name,{flex:1}]}>{rank} · {demo.elo} ELO</Text>
            <Text style={s.detail}>Objectif {next}</Text>
          </View>
          <View style={s.track}><View style={[s.fill,{width:Math.min(100,Math.max(0,100-(next-demo.elo)/5))+'%'}]}/></View>
        </>}
      </View>
      <Action title={busy ? 'Reprendre la course' : 'Lancer une Ghost Race'} icon="play" onPress={()=>navigation.navigate('Run')}/>
      {challenge && <Entry active title={challenge.user.username+' a battu ton ghost'} detail={challenge.course.name}
        value="Revanche" onPress={()=>navigation.navigate('Amis')}/>}
      <Text style={s.section}>Dernière sortie</Text>
      {latest ? <Entry title={latest.title || new Date(latest.startedAt).toLocaleDateString('fr-FR')}
        detail={formatDuration(latest.durationMs)+'  ·  '+paceFrom(latest.distanceM, latest.durationMs)+' /km'+
          (latest.pending ? '  ·  En attente' : delta == null ? '' : '  ·  '+ (delta>0?'+':'')+Math.round(delta/1000)+' s vs ghost')}
        value={km(latest.distanceM/1000)+' km'} onPress={()=>navigation.navigate('Profil')}/> :
        <Text style={s.detail}>Ta première course apparaîtra ici.</Text>}
      <Text style={s.section}>{demo ? 'Parcours à Barcelone' : 'Mes parcours'}</Text>
      {demo ? routes.map((r,i)=><Entry key={r.title} title={r.title} detail={'Temps cible · '+clock(r.seconds)}
        value={r.km+' km'} onPress={()=>onCourse(i)}/>) :
        courses.slice(0,3).map(c=><Entry key={c.id} title={c.name} value={km(c.distanceM/1000)+' km'} onPress={()=>onCourse(c)}/>)}
      {!demo && !courses.length && <Entry title="Découvrir les parcours" detail="Retrouve les parcours du classement" onPress={()=>navigation.navigate('Classement')}/>}
      {onDemo && <Action title="Essayer le mode démo" secondary onPress={onDemo}/>}
    </ScrollView>
  );
}

export default function HomeScreen({navigation,onDemo}) {
  const user = useAuthStore(s=>s.user);
  const runs = useRunStore(s=>s.runs);
  const busy = useRunStore(s=>s.isRunning || s.starting);
  const courses = useCourseStore(s=>s.courses);
  const challenge = useFriendStore(s=>s.notifications[0]);
  const [loaded,setLoaded] = useState(false);
  useEffect(()=>{
    let live=true;
    Promise.all([useRunStore.getState().init(),useCourseStore.getState().loadCourses()])
      .finally(()=>{ if(live) setLoaded(true); });
    return ()=>{live=false;};
  },[]);
  const recovered=useRunStore(s=>s.recoverableRun);
  useEffect(()=>{ if(recovered) navigation.navigate('Run'); },[recovered,navigation]);
  return <Home name={user?.username} runs={loaded ? runs : []} courses={loaded ? courses : []} busy={busy}
    challenge={challenge} navigation={navigation} onDemo={busy || recovered ? null : onDemo}
    onCourse={course=>{
      if(!busy) {
        useRunStore.getState().setGhostMode('course:'+course.id);
        useRunStore.getState().setRefreshPreview(true);
      }
      navigation.navigate('Run');
    }}/>;
}

export const s = StyleSheet.create({
  page:{padding:18,gap:12,paddingBottom:36},
  row:{flexDirection:'row',alignItems:'center',gap:9},
  title:{fontSize:29,fontWeight:'900',letterSpacing:-1,color:C.text},
  kicker:{fontSize:11,fontWeight:'800',letterSpacing:1.35,color:C.accent},
  card:{padding:18,gap:16,borderRadius:24,backgroundColor:C.surface,borderWidth:1,borderColor:C.border},
  avatar:{height:48,width:48,borderRadius:24,backgroundColor:C.selected,alignItems:'center',justifyContent:'center'},
  chart:{flexDirection:'row',flex:1,alignItems:'flex-end'},
  big:{color:C.text,fontSize:40,letterSpacing:-1.6,fontWeight:'900',fontVariant:['tabular-nums'],flexShrink:1},
  section:{color:C.text,fontSize:20,fontWeight:'800',letterSpacing:-0.5,marginTop:8},
  name:{fontSize:16,fontWeight:'700',color:C.text},
  detail:{fontSize:13,lineHeight:19,color:C.secondary},
  number:{fontSize:16,fontWeight:'800',color:C.accent,fontVariant:['tabular-nums']},
  action:{padding:16,borderRadius:30,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:10},
  entry:{backgroundColor:C.surface,borderRadius:18,padding:15},
  track:{height:6,backgroundColor:C.border,borderRadius:4,overflow:'hidden'},
  fill:{height:6,backgroundColor:C.accent,borderRadius:4},
});