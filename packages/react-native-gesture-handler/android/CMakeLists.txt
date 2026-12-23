cmake_minimum_required(VERSION 3.13)
project(GestureHandlerCodegen)

set(CMAKE_VERBOSE_MAKEFILE on)
set(CMAKE_CXX_STANDARD 20)

unset(RNGESTUREHANDLER_CODEGEN_JNI_DIR)
if(DEFINED RNGESTUREHANDLER_CODEGEN_DIR AND NOT "${RNGESTUREHANDLER_CODEGEN_DIR}" STREQUAL "")
  set(RNGESTUREHANDLER_CODEGEN_JNI_DIR "${RNGESTUREHANDLER_CODEGEN_DIR}")
elseif(DEFINED PROJECT_BUILD_DIR AND NOT "${PROJECT_BUILD_DIR}" STREQUAL "")
  file(TO_CMAKE_PATH "${PROJECT_BUILD_DIR}" _rngh_project_build_dir)
  set(_rngh_codegen_dir_file "${_rngh_project_build_dir}/generated/rngesturehandler/codegen-jni-dir.txt")
  if(EXISTS "${_rngh_codegen_dir_file}")
    set_property(
      DIRECTORY
      APPEND
      PROPERTY CMAKE_CONFIGURE_DEPENDS "${_rngh_codegen_dir_file}"
    )
    file(READ "${_rngh_codegen_dir_file}" _rngh_codegen_dir_from_file)
    string(STRIP "${_rngh_codegen_dir_from_file}" _rngh_codegen_dir_from_file)
    if(NOT "${_rngh_codegen_dir_from_file}" STREQUAL "")
      set(RNGESTUREHANDLER_CODEGEN_JNI_DIR "${_rngh_codegen_dir_from_file}")
    endif()
  endif()
endif()

if(NOT DEFINED RNGESTUREHANDLER_CODEGEN_JNI_DIR)
  set(RNGESTUREHANDLER_CODEGEN_JNI_DIR "${CMAKE_CURRENT_SOURCE_DIR}/build/generated/source/codegen/jni")
endif()

file(TO_CMAKE_PATH "${RNGESTUREHANDLER_CODEGEN_JNI_DIR}" RNGESTUREHANDLER_CODEGEN_JNI_DIR)
string(REGEX REPLACE "/+$" "" RNGESTUREHANDLER_CODEGEN_JNI_DIR "${RNGESTUREHANDLER_CODEGEN_JNI_DIR}")

file(GLOB_RECURSE rn_gesture_handler_SRCS CONFIGURE_DEPENDS ../shared/shadowNodes/*.cpp)
file(GLOB_RECURSE rn_gesture_handler_codegen_SRCS CONFIGURE_DEPENDS "${RNGESTUREHANDLER_CODEGEN_JNI_DIR}/*.cpp")

add_library(
  react_codegen_rngesturehandler_codegen
  SHARED
  ${rn_gesture_handler_SRCS}
  ${rn_gesture_handler_codegen_SRCS}
)

if(ReactAndroid_VERSION_MINOR GREATER_EQUAL 80)
  target_compile_reactnative_options(react_codegen_rngesturehandler_codegen PRIVATE)
endif()

target_include_directories(react_codegen_rngesturehandler_codegen PUBLIC ../shared/shadowNodes)
target_include_directories(react_codegen_rngesturehandler_codegen PUBLIC "${RNGESTUREHANDLER_CODEGEN_JNI_DIR}")

target_link_libraries(
  react_codegen_rngesturehandler_codegen
  fbjni
  jsi
  reactnative
)
