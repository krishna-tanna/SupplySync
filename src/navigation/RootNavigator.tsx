import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { colors } from '../theme';

// Auth screens
import { LoginScreen } from '../screens/auth/LoginScreen';
import { RegisterScreen } from '../screens/auth/RegisterScreen';
import {
  ForgotPasswordScreen,
  OtpVerificationScreen,
  RegisterSuccessScreen,
  ResetPasswordScreen,
} from '../screens/auth/ForgotFlowScreens';

// Main tabs
import { HomeScreen } from '../screens/home/HomeScreen';
import { MarketplaceScreen } from '../screens/marketplace/MarketplaceScreen';
import { StartJourneyScreen } from '../screens/journey/StartJourneyScreen';
import {
  DispatchFormScreen,
  ReceivingVerificationScreen,
  ShipmentDetailScreen,
  ShipmentsListScreen,
} from '../screens/shipments/ShipmentsScreens';
import {
  EditBusinessProfileScreen,
  ProfileScreen,
  SettingsScreen,
} from '../screens/profile/ProfileAndSettingsScreens';

// Stack screens
import {
  AddEditListingScreen,
  BusinessProfileScreen,
  ListingDetailScreen,
  MyListingsScreen,
} from '../screens/marketplace/ListingScreens';
import { OrderDetailScreen, OrdersListScreen } from '../screens/orders/OrdersScreens';
import { InventoryScreen } from '../screens/inventory/InventoryScreens';
import {
  TransporterDetailScreen,
  TransportersScreen,
  WarehouseDetailScreen,
  WarehousesScreen,
} from '../screens/logistics/LogisticsScreens';
import {
  AIControlTowerScreen,
  AIRecommendationDetailScreen,
} from '../screens/ai-control-tower/AIControlTowerScreens';
import { NotificationsScreen } from '../screens/notifications/NotificationsScreen';
import { GuidedTourModal } from '../components/app-guide/GuidedTourModal';

const AuthStack = createNativeStackNavigator();
const AppStack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function AuthNavigator() {
  return (
    <AuthStack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
      <AuthStack.Screen name="Login" component={LoginScreen} />
      <AuthStack.Screen name="Register" component={RegisterScreen} />
      <AuthStack.Screen name="RegisterSuccess" component={RegisterSuccessScreen} />
      <AuthStack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <AuthStack.Screen name="OtpVerification" component={OtpVerificationScreen} />
      <AuthStack.Screen name="ResetPassword" component={ResetPasswordScreen} />
    </AuthStack.Navigator>
  );
}

function MainTabNavigator() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.leafGreen,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: {
          backgroundColor: colors.white,
          borderTopColor: colors.border,
          height: 62,
          paddingTop: 6,
          paddingBottom: 8,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
        tabBarIcon: ({ color, size, focused }) => {
          let name: keyof typeof Ionicons.glyphMap = 'home-outline';
          if (route.name === 'HomeTab') name = focused ? 'home' : 'home-outline';
          else if (route.name === 'ExploreTab') name = focused ? 'compass' : 'compass-outline';
          else if (route.name === 'JourneyTab') name = focused ? 'navigate-circle' : 'navigate-circle-outline';
          else if (route.name === 'ShipmentsTab') name = focused ? 'cube' : 'cube-outline';
          else if (route.name === 'ProfileTab') name = focused ? 'business' : 'business-outline';
          return <Ionicons name={name} size={route.name === 'JourneyTab' ? size + 3 : size} color={color} />;
        },
      })}
    >
      <Tab.Screen name="HomeTab" component={HomeScreen} options={{ title: 'Home' }} />
      <Tab.Screen name="ExploreTab" component={MarketplaceScreen} options={{ title: 'Explore' }} />
      <Tab.Screen name="JourneyTab" component={StartJourneyScreen} options={{ title: 'Journey' }} />
      <Tab.Screen name="ShipmentsTab" component={ShipmentsListScreen} options={{ title: 'Shipments' }} />
      <Tab.Screen name="ProfileTab" component={ProfileScreen} options={{ title: 'Profile' }} />
    </Tab.Navigator>
  );
}

function AppStackNavigator() {
  return (
    <>
      <AppStack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
        <AppStack.Screen name="MainTabs" component={MainTabNavigator} />
        <AppStack.Screen name="ListingDetail" component={ListingDetailScreen} />
        <AppStack.Screen name="AddEditListing" component={AddEditListingScreen} />
        <AppStack.Screen name="MyListings" component={MyListingsScreen} />
        <AppStack.Screen name="BusinessProfile" component={BusinessProfileScreen} />
        <AppStack.Screen name="EditBusinessProfile" component={EditBusinessProfileScreen} />
        <AppStack.Screen name="Orders" component={OrdersListScreen} />
        <AppStack.Screen name="OrderDetail" component={OrderDetailScreen} />
        <AppStack.Screen name="Inventory" component={InventoryScreen} />
        <AppStack.Screen name="ShipmentDetail" component={ShipmentDetailScreen} />
        <AppStack.Screen name="DispatchForm" component={DispatchFormScreen} />
        <AppStack.Screen name="ReceivingVerification" component={ReceivingVerificationScreen} />
        <AppStack.Screen name="Transporters" component={TransportersScreen} />
        <AppStack.Screen name="TransporterDetail" component={TransporterDetailScreen} />
        <AppStack.Screen name="Warehouses" component={WarehousesScreen} />
        <AppStack.Screen name="WarehouseDetail" component={WarehouseDetailScreen} />
        <AppStack.Screen name="AIControlTower" component={AIControlTowerScreen} />
        <AppStack.Screen name="AIRecommendationDetail" component={AIRecommendationDetailScreen} />
        <AppStack.Screen name="Notifications" component={NotificationsScreen} />
        <AppStack.Screen name="Settings" component={SettingsScreen} />
      </AppStack.Navigator>
      <GuidedTourModal />
    </>
  );
}

export function RootNavigator() {
  const hydrated = useAppStore((s) => s.hydrated);
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);

  if (!hydrated) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color={colors.leafGreen} />
      </View>
    );
  }

  return (
    <NavigationContainer>
      {isAuthenticated ? <AppStackNavigator /> : <AuthNavigator />}
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.ivory,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
